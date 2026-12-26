// Orders: only the allowed steps, stock and bill exactly once, prices of the moment of ordering, and nobody else's data.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { registerConsumers } from '../../src/modules/events/consumers';
import { app, login, newPhone, onboardedOwner } from '../helpers';

const V = '/api/v1';
type Auth = { Authorization: string };
const post = (auth: Auth, path: string, json: object = {}) => request(app).post(V + path).set(auth).send(json);
const get = async (auth: Auth, path: string) => (await request(app).get(V + path).set(auth).expect(200)).body;

interface World { owner: Auth; shop: string; sana: Auth; sanaId: string; items: Record<string, string>; phone: string }
let n = 0;
async function shopWith(phone = newPhone()): Promise<World> {
  const o = await onboardedOwner(`Shop ${++n}`), owner = o.auth;
  const { business } = await get(owner, '/me');
  const items: Record<string, string> = {};
  for (const [name, unit, price, stockQty] of [['آلو', 'kg', 80, 20], ['دودھ', 'litre', 220, 10], ['انڈے', 'piece', 30, 60]] as const) {
    items[name] = (await post(owner, '/products', { name, unit, price, stockQty }).expect(201)).body._id;
  }
  const sanaId = (await post(owner, '/customers', { name: 'ثنا', phone }).expect(201)).body._id;
  await request(app).patch(`${V}/customers/${sanaId}`).set(owner).send({ address: 'گلی 4' }).expect(200);
  const sana = { Authorization: `Bearer ${(await login('customer', phone)).accessToken}` };
  return { owner, shop: business.id, sana, sanaId, items, phone };
}
let key = 0;
const basket = (w: World, over: object = {}) => ({ key: `press-${++key}-xyz`, deliver: 'home', pay: 'khata', lines: [{ productId: w.items['آلو'], qty: 2 }, { productId: w.items['دودھ'], qty: 1 }], ...over });
const order = async (w: World, over: object = {}) => (await post(w.sana, `/portal/shops/${w.shop}/orders`, basket(w, over)).expect(201)).body;
const stock = async (w: World, name: string) => (await get(w.owner, '/products?limit=100')).items.find((p: any) => p.name === name).stockQty;
const list = async (w: World) => (await get(w.owner, '/orders')).items;

/** Press a button of the owner and confirm it. */
async function act(w: World, type: string, params: object, entryId?: string, productId?: string) {
  const c = (await post(w.owner, '/voice/actions', { type, params, ...(type.startsWith('order.') && { customerId: w.sanaId }), ...(entryId && { entryId }), ...(productId && { productId }) })).body;
  return c.status === 'awaiting_confirmation' ? confirm(w, c.id) : c;
}
async function confirm(w: World, id: string) {
  await post(w.owner, `/voice/commands/${id}/confirm`);
  return finished(w, id, (s) => s !== 'executing' && s !== 'awaiting_confirmation');
}
async function finished(w: World, id: string, ok: (s: string) => boolean) {
  for (let i = 0; i < 100; i++) {
    const c = await get(w.owner, `/voice/commands/${id}`);
    if (ok(c.status)) return c;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timeout');
}
const say = async (w: World, text: string) => {
  const c = (await post(w.owner, '/voice/commands', { text }).expect(202)).body;
  return finished(w, c.id, (s) => s !== 'received' && s !== 'processing');
};

describe('orders', () => {
  let w: World;
  beforeAll(async () => { registerConsumers(); w = await shopWith(); });

  it('goes new, accepted, ready, on the way, delivered: stock goes down once and the khata bill is written once', async () => {
    const o = await order(w);
    expect(o).toMatchObject({ status: 'new', total: 380, address: 'گلی 4' });
    expect(await stock(w, 'آلو')).toBe(20);                                     // sending an order takes nothing
    expect((await act(w, 'order.ready', {}, o.id)).message.code).toBe('NO_ORDER');   // a step cannot be jumped over
    expect((await act(w, 'order.delivered', {}, o.id)).message.code).toBe('NO_ORDER');
    expect((await act(w, 'order.accept', {}, o.id)).status).toBe('executed');
    expect(await stock(w, 'آلو')).toBe(18);
    expect((await act(w, 'order.accept', {}, o.id)).message.code).toBe('NO_ORDER');
    await act(w, 'order.ready', {}, o.id);
    expect((await act(w, 'order.delivered', {}, o.id)).message.code).toBe('NO_ORDER');   // to the home: first on the way
    await act(w, 'order.onway', {}, o.id);
    const done = await act(w, 'order.delivered', {}, o.id);
    expect(done).toMatchObject({ status: 'executed', results: [{ ok: true, ref: { status: 'delivered', invoiceNumber: 'INV-000001' } }] });
    expect(await stock(w, 'آلو')).toBe(18);                                     // the bill does not take the items a second time
    expect(await stock(w, 'دودھ')).toBe(9);
    const bills = (await get(w.owner, '/invoices')).items;
    expect(bills).toHaveLength(1);
    expect(bills[0]).toMatchObject({ total: 380, balance: 380, status: 'unpaid' });
    expect((await get(w.sana, '/portal/shops')).items[0].due).toBe(380);
    expect((await get(w.sana, `/portal/shops/${w.shop}/account`)).due).toBe(380);
  });

  it('two confirmations of "delivered" at the same moment write one bill', async () => {
    const x = await shopWith(), o = await order(x, { deliver: 'pickup', pay: 'cash' });
    await act(x, 'order.accept', {}, o.id);
    await act(x, 'order.ready', {}, o.id);
    const { moveOrder } = await import('../../src/modules/orders/order.service');
    const { runWithTenant } = await import('../../src/platform/context');
    const both = await Promise.allSettled([1, 2].map(() => runWithTenant(x.shop, 't', () => moveOrder({ id: o.id, to: 'delivered', by: 'owner' }))));
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const bills = (await get(x.owner, '/invoices')).items;
    expect(bills).toHaveLength(1);
    expect(bills[0]).toMatchObject({ total: 380, balance: 0, status: 'paid' });   // cash: nothing in the khata
    expect((await get(x.sana, '/portal/shops')).items[0].due).toBe(0);
  });

  it('a double press of "send" makes one order', async () => {
    const x = await shopWith(), body = basket(x);
    const both = await Promise.all([1, 2].map(() => post(x.sana, `/portal/shops/${x.shop}/orders`, body)));
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(both[0].body.id).toBe(both[1].body.id);
    expect(await list(x)).toHaveLength(1);
  });

  it('keeps the price of the moment of ordering, and never takes a price from the browser', async () => {
    const x = await shopWith(), o = await order(x);
    await request(app).patch(`${V}/products/${x.items['آلو']}`).set(x.owner).send({ price: 500 }).expect(200);
    expect((await list(x))[0]).toMatchObject({ id: o.id, total: 380 });
    await post(x.sana, `/portal/shops/${x.shop}/orders`, basket(x, { lines: [{ productId: x.items['آلو'], qty: 1, unitPrice: 1 }] })).expect(400);
    await post(x.sana, `/portal/shops/${x.shop}/orders`, basket(x, { total: 1 })).expect(400);
  });

  it('refuses what the shop does not have, a missing address, and a closed shop', async () => {
    const x = await shopWith(), send = (over: object) => post(x.sana, `/portal/shops/${x.shop}/orders`, basket(x, over));
    expect((await send({ lines: [{ productId: x.items['دودھ'], qty: 11 }] })).body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    await post(x.owner, `/products/${x.items['دودھ']}/stock/adjust`, { qty: 0 });
    await act(x, 'orders.close', {});
    expect((await send({})).body.error.code).toBe('ORDERS_CLOSED');
    expect((await get(x.sana, '/portal/shops')).items[0].closed).toBe(true);
    expect((await say(x, 'آن لائن آرڈر کھول دو')).status).toBe('awaiting_confirmation');
    await act(x, 'orders.open', {});
    expect((await send({ lines: [{ productId: x.items['آلو'], qty: 1 }] })).status).toBe(201);
    const y = await shopWith();
    await request(app).patch(`${V}/customers/${y.sanaId}`).set(y.owner).send({ address: null });
    const plain = (await post(y.owner, '/customers', { name: 'خالد', phone: newPhone() })).body;
    const khalid = { Authorization: `Bearer ${(await login('customer', plain.phone.replace('+92', '0'))).accessToken}` };
    expect((await post(khalid, `/portal/shops/${y.shop}/orders`, basket(y)).expect(422)).body.error.code).toBe('ADDRESS_REQUIRED');
    await post(khalid, `/portal/shops/${y.shop}/orders`, basket(y, { deliver: 'pickup' })).expect(201);
  });

  it('the customer can cancel only before the shop accepts; the owner cancelling later puts the stock back', async () => {
    const x = await shopWith(), a = await order(x);
    await post(x.sana, `/portal/orders/${a.id}/cancel`).expect(200);
    const b = await order(x);
    await act(x, 'order.accept', {}, b.id);
    expect(await stock(x, 'دودھ')).toBe(9);
    expect((await post(x.sana, `/portal/orders/${b.id}/cancel`).expect(409)).body.error.code).toBe('ORDER_STEP');
    expect((await act(x, 'order.refuse', { reason: 'دکان بند ہے' }, b.id)).results[0].ref.status).toBe('cancelled');
    expect([await stock(x, 'آلو'), await stock(x, 'دودھ')]).toEqual([20, 10]);
    const c = await order(x);
    expect((await act(x, 'order.refuse', {}, c.id)).results[0].ref.status).toBe('refused');
    expect(await stock(x, 'آلو')).toBe(20);
    expect((await get(x.owner, '/invoices')).items).toHaveLength(0);
  });

  it('"accept Sana\'s order, there is no milk": shown first, then done together, and the customer is told', async () => {
    const x = await shopWith(), o = await order(x);
    const c = await say(x, 'ثنا کا آرڈر قبول ہے، دودھ نہیں ہے');
    expect(c.status).toBe('awaiting_confirmation');
    expect(c.actions.map((a: any) => a.type)).toEqual(['order.finished', 'order.accept']);
    expect(c.actions[1]).toMatchObject({ total: 160, items: [{ name: 'آلو', finished: false }, { name: 'دودھ', finished: true }] });
    expect(await stock(x, 'آلو')).toBe(20);                                     // nothing before the yes
    expect((await confirm(x, c.id)).status).toBe('executed');
    expect((await list(x))[0]).toMatchObject({ id: o.id, status: 'accepted', total: 160 });
    expect([await stock(x, 'آلو'), await stock(x, 'دودھ')]).toEqual([18, 10]);
    for (let i = 0; i < 60; i++) {
      const steps = (await get(x.sana, `/portal/chats/${x.shop}/messages`)).items.map((m: any) => m.orderChange);
      if (steps.includes('accepted') && steps.includes('changed') && steps.includes('new')) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('the customer got no message');
  });

  it('changing an accepted order moves the stock with it, and the last item cannot be taken away', async () => {
    const x = await shopWith(), o = await order(x);
    await act(x, 'order.accept', {}, o.id);
    await act(x, 'order.change', { qty: 5 }, o.id, x.items['آلو']);
    expect(await stock(x, 'آلو')).toBe(15);
    await act(x, 'order.change', { qty: 1 }, o.id, x.items['آلو']);
    expect(await stock(x, 'آلو')).toBe(19);
    await act(x, 'order.finished', {}, o.id, x.items['دودھ']);
    expect(await stock(x, 'دودھ')).toBe(10);
    expect((await act(x, 'order.finished', {}, o.id, x.items['آلو'])).status).toBe('failed');
    expect((await list(x))[0].total).toBe(80);
  });

  it('fills the basket from speech without ordering anything', async () => {
    const x = await shopWith();
    const r = (await post(x.sana, `/portal/shops/${x.shop}/basket`, { language: 'ur', text: 'دو کلو آلو، چھ انڈے اور ایک ڈبل روٹی' }).expect(200)).body;
    expect(r.lines).toEqual([{ productId: x.items['آلو'], qty: 2 }, { productId: x.items['انڈے'], qty: 6 }]);
    expect(r.unknown).toEqual(['ڈبل روٹی']);
    // An owner's command from a customer does nothing at all.
    expect((await post(x.sana, `/portal/shops/${x.shop}/basket`, { language: 'ur', text: 'آن لائن آرڈر بند کر دو' }).expect(200)).body.lines).toEqual([]);
    expect(await list(x)).toHaveLength(0);
    expect((await get(x.sana, '/portal/shops')).items[0].closed).toBe(false);
  });

  it('keeps customers and shops apart', async () => {
    const x = await shopWith(), other = await shopWith(), o = await order(x);
    await post(other.sana, `/portal/orders/${o.id}/cancel`).expect(404);
    expect((await get(other.sana, `/portal/orders?shop=${x.shop}`)).items).toEqual([]);
    for (const path of ['products', 'account']) await request(app).get(`${V}/portal/shops/${x.shop}/${path}`).set(other.sana).expect(404);
    await post(other.sana, `/portal/shops/${x.shop}/orders`, basket(x)).expect(404);
    await post(x.sana, `/portal/shops/${x.shop}/orders`, basket(other)).expect(404);   // another shop's items
    expect(await list(other)).toEqual([]);
    expect((await act(other, 'order.accept', {}, o.id)).message.code).toBe('NO_ORDER');
    await request(app).get(`${V}/orders`).set(x.sana).expect(403);
    const products = (await get(x.sana, `/portal/shops/${x.shop}/products`)).items;
    expect(products[0]).not.toHaveProperty('stockQty');
  });

  it('a customer of two shops sees both', async () => {
    const x = await shopWith(), y = await onboardedOwner('Second');
    await post(y.auth, '/customers', { name: 'ثنا بی بی', phone: x.phone }).expect(201);
    expect((await get(x.sana, '/portal/shops')).items.map((s: any) => s.name)).toEqual([expect.stringContaining('Shop'), 'Second']);
  });
});
