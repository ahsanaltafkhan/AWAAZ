// The counter: the open bill, cash and khata, held bills, stock, and double clicks. Voice uses the mock sentences.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, onboardedOwner } from '../helpers';
import { setAiClient } from '../../src/modules/voice/aiClient';
import { mockClient } from '../../src/modules/voice/mockClient';
import sentences from '../../src/modules/voice/mockSentences.json';
import { registerConsumers } from '../../src/modules/events/consumers';
import { memoryTransport } from '../../src/platform/bus';

type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let O: Owner;
const id: Record<string, string> = {};
const call = async (method: 'get' | 'post' | 'patch', url: string, body?: object, status = method === 'post' ? 201 : 200, o = O) => {
  const r = await request(app)[method](`/api/v1${url}`).set(o.auth).send(body);
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r.body;
};
const open = async () => (await call('get', '/bills')).open;
const stock = async (name: string) => (await call('get', `/products/${id[name]}`)).stockQty;
const invoices = async () => (await call('get', '/invoices')).items;
const say = async (text: string) => {
  const r = await call('post', '/voice/commands', { text }, 202);
  await memoryTransport.drain();
  return call('get', `/voice/commands/${r.id}`);
};
const confirm = async (cid: string) => {
  await call('post', `/voice/commands/${cid}/confirm`, {}, 202);
  await memoryTransport.drain();
  return call('get', `/voice/commands/${cid}`);
};

beforeAll(() => { setAiClient(mockClient); registerConsumers(); });
beforeEach(async () => {
  O = await onboardedOwner();
  for (const [name, unit, price, stockQty] of [['آلو', 'kg', 80, 10], ['چائے پتی', 'packet', 400, 3], ['انڈے', 'piece', 30, 60], ['ٹماٹر', 'kg', 150, 5], ['مرچ', 'kg', 600, 2]] as const) {
    id[name] = (await call('post', '/products', { name, unit, price, stockQty }))._id;
  }
  id.احمد = (await call('post', '/customers', { name: 'احمد' }))._id;
});
const add = (name: string, qty = 1) => call('post', '/bills/lines', { productId: id[name], qty });

describe('the open bill', () => {
  it('a tap adds one, the same item only raises its quantity, and the server works out the total', async () => {
    await add('آلو');
    const b = await add('آلو', 0.5);
    expect(b.open).toMatchObject({ total: 120, lines: [{ name: 'آلو', qty: 1.5, total: 120, image: 'potato', unit: 'kg' }] });
    expect(await stock('آلو')).toBe(10);   // nothing is sold yet
    const line = b.open.lines[0].id;
    expect((await call('patch', `/bills/lines/${line}`, { qty: 3 })).open.total).toBe(240);
    expect((await call('patch', `/bills/lines/${line}`, { qty: 0 })).open.lines).toEqual([]);
  });
  it('many quick taps at the same moment are all counted, on one bill', async () => {
    await Promise.all(Array.from({ length: 6 }, () => add('انڈے')));
    expect((await open()).lines).toMatchObject([{ qty: 6 }]);
  });
  it('an item that is not in the list needs a name and a price', async () => {
    await call('post', '/bills/lines', { name: 'پتنگ' }, 422);
    expect((await call('post', '/bills/lines', { name: 'پتنگ', unitPrice: 50, qty: 2 })).open.total).toBe(100);
  });
  it('hold, start another, and swap back', async () => {
    await add('آلو', 2);
    expect(await call('post', '/bills/hold', undefined, 200)).toMatchObject({ open: { id: null }, held: [{ total: 160 }] });
    const second = await add('انڈے', 6);
    const back = await call('post', `/bills/${second.held[0].id}/reopen`, undefined, 200);
    expect(back).toMatchObject({ open: { total: 160 }, held: [{ total: 180 }] });
  });
});

describe('cash received', () => {
  it('saves a paid bill without a customer, lowers the stock and gives the change', async () => {
    await add('آلو', 2); await add('چائے پتی'); await add('انڈے', 6);
    const b = await call('patch', '/bills/open', { given: 1000 });
    expect(b.open).toMatchObject({ total: 740, given: 1000, change: 260 });
    expect(await call('post', `/bills/${b.open.id}/cash`, { total: 740 }, 200)).toMatchObject({ total: 740, change: 260, invoiceNumber: 'INV-000001' });
    expect([await stock('آلو'), await stock('چائے پتی'), await stock('انڈے')]).toEqual([8, 2, 54]);
    expect(await invoices()).toMatchObject([{ status: 'paid', total: 740, balance: 0, cashPaid: 740 }]);
    expect(await call('get', '/reports/daily-sales')).toMatchObject({ salesTotal: 740, paymentsReceived: 740 });
    expect((await open()).lines).toEqual([]);
    expect((await call('get', '/products/best')).items).toHaveLength(3);
    await memoryTransport.drain();   // the chat consumer accepts a bill without a customer
  });
  it('a double click saves once: five clicks at the same moment, one invoice, stock lowered once', async () => {
    const b = (await add('آلو', 2)).open;
    const all = await Promise.all(Array.from({ length: 5 }, () => request(app).post(`/api/v1/bills/${b.id}/cash`).set(O.auth).send({ total: 160 })));
    expect(all.map((r) => [r.status, r.body.invoiceNumber])).toEqual(Array(5).fill([200, 'INV-000001']));
    expect(await invoices()).toHaveLength(1);
    expect(await stock('آلو')).toBe(8);
  });
  it('refuses when the amount on the screen is not the amount of the bill, or too little was given', async () => {
    const b = (await add('آلو', 2)).open;
    await call('post', `/bills/${b.id}/cash`, { total: 1 }, 409);
    await call('patch', '/bills/open', { given: 100 });
    await call('post', `/bills/${b.id}/cash`, { total: 160 }, 422);
    expect(await invoices()).toEqual([]);
    expect((await open()).total).toBe(160);
  });
  it('sells more than the stock says: warned, stock ends at zero and never below', async () => {
    const b = (await add('چائے پتی', 5)).open;
    expect(b.lines[0]).toMatchObject({ short: true, inStock: 3 });
    await call('post', `/bills/${b.id}/cash`, { total: 2000 }, 200);
    expect(await stock('چائے پتی')).toBe(0);
  });
});

describe('to khata', () => {
  const khata = (customerId?: string) => request(app).post('/api/v1/voice/actions').set(O.auth).send({ type: 'bill.khata', ...(customerId && { customerId }) });
  it('needs a customer, then a confirmation; a second confirmation does nothing', async () => {
    await add('آلو', 2);
    expect((await khata()).status).toBe(400);
    const c = (await khata(id.احمد).expect(201)).body;
    expect(c).toMatchObject({ status: 'awaiting_confirmation', input: 'button', actions: [{ total: 160, customer: { name: 'احمد' }, items: [{ name: 'آلو', image: 'potato' }] }] });
    expect(await invoices()).toEqual([]);
    expect(await confirm(c.id)).toMatchObject({ status: 'executed', results: [{ ref: { invoiceNumber: 'INV-000001', customerId: id.احمد } }] });
    await call('post', `/voice/commands/${c.id}/confirm`, {}, 409);
    expect(await invoices()).toMatchObject([{ status: 'unpaid', balance: 160, customerName: 'احمد' }]);
    expect(await stock('آلو')).toBe(8);
  });
  it('a bill changed after the question is not saved', async () => {
    await add('آلو', 2);
    const c = (await khata(id.احمد)).body;
    await add('آلو', 1);
    expect(await confirm(c.id)).toMatchObject({ status: 'failed', results: [{ ok: false, error: { code: 'BILL_CHANGED' } }] });
    expect((await open()).total).toBe(240);
  });
  it('buttons cannot ask for questions, unknown commands or another shop\'s customer', async () => {
    const other = await onboardedOwner('Other');
    const theirs = (await call('post', '/customers', { name: 'Theirs' }, 201, other))._id;
    await add('آلو');
    expect((await khata(theirs)).status).toBe(404);
    await call('post', '/voice/actions', { type: 'report.inventory' }, 400);
    await call('post', '/voice/actions', { type: '__proto__' }, 400);
  });
});

describe('by voice', () => {
  const by = (type: string) => sentences.find((s) => s.actions[0].type === type)!.say as Record<string, string>;
  it.each(['ur', 'pa', 'ps', 'sd', 'skr', 'en'])('%s: items go on the bill at once, and cash asks first', async (lang) => {
    expect(await say(by('bill.add')[lang])).toMatchObject({ status: 'executed' });
    expect(await open()).toMatchObject({ total: 740, lines: [{ name: 'آلو', qty: 2 }, { name: 'چائے پتی', qty: 1 }, { name: 'انڈے', qty: 6 }] });
    await say(by('bill.change')[lang]);
    await say(by('bill.remove')[lang]);
    await say(by('bill.given')[lang]);
    expect(await open()).toMatchObject({ total: 420, given: 1000, change: 580 });
    await say(by('bill.hold')[lang]);
    expect((await open()).lines).toEqual([]);
    await say(by('bill.reopen')[lang]);
    const c = await say(by('bill.cash')[lang]);
    expect(c).toMatchObject({ status: 'awaiting_confirmation', actions: [{ total: 420, bill: { given: 1000 } }] });
    expect(await invoices()).toEqual([]);
    expect(await confirm(c.id)).toMatchObject({ status: 'executed', results: [{ ref: { change: 580 } }] });
    expect(await invoices()).toMatchObject([{ total: 420, status: 'paid' }]);
  });
  it('half a kilo and 250 grams', async () => {
    await say('آدھا کلو ٹماٹر اور ڈھائی سو گرام مرچ');
    expect(await open()).toMatchObject({ total: 225, lines: [{ qty: 0.5, total: 75 }, { qty: 0.25, total: 150 }] });
  });
  it('writes the bill in the khata of the customer who was named', async () => {
    await add('آلو', 2);
    const c = await say('احمد کے کھاتے میں لکھ دو');
    expect(c).toMatchObject({ status: 'awaiting_confirmation', actions: [{ customer: { id: id.احمد }, total: 160 }] });
  });
  it('an empty bill and an item that is not on it are explained', async () => {
    expect(await say('نقد مل گیا')).toMatchObject({ status: 'rejected', message: { code: 'EMPTY_BILL' } });
    expect(await say('چائے نکال دو')).toMatchObject({ status: 'rejected', message: { code: 'NOT_ON_BILL' } });
  });
});

it('one shop never sees or finishes another shop\'s bill', async () => {
  const b = (await add('آلو', 2)).open;
  const other = await onboardedOwner('Other');
  expect(await call('get', '/bills', undefined, 200, other)).toEqual({ open: { id: null, lines: [], total: 0, customer: null, given: null, change: null }, held: [] });
  await call('post', `/bills/${b.id}/cash`, { total: 160 }, 404, other);
  await call('patch', `/bills/lines/${b.lines[0].id}`, { qty: 1 }, 404, other);
  await call('post', '/bills/lines', { productId: id.آلو }, 404, other);
});
