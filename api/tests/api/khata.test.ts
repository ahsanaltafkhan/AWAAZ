// The khata: cancelled entries, old balances, "I paid" requests, and voice messages.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, login, newPhone, onboardedOwner, wav } from '../helpers';
import { registerConsumers } from '../../src/modules/events/consumers';
import { memoryTransport } from '../../src/platform/bus';
import { setAiClient } from '../../src/modules/voice/aiClient';
import { mockClient } from '../../src/modules/voice/mockClient';
import sentences from '../../src/modules/voice/mockSentences.json';

type Auth = { Authorization: string };
let shop: Auth, buyer: Auth, stranger: Auth, ahmed: string, shopId: string, potato: string;
const call = async (method: 'get' | 'post' | 'patch', auth: Auth, url: string, body?: object, status = method === 'post' ? 201 : 200) => {
  const r = await request(app)[method](`/api/v1${url}`).set(auth).send(body);
  expect(r.status, `${url} ${JSON.stringify(r.body)}`).toBe(status);
  await memoryTransport.drain();
  return r.body;
};
const get = (url: string, auth = shop, status = 200) => call('get', auth, url, undefined, status);
const post = (url: string, body: object, status = 201, auth = shop) => call('post', auth, url, body, status);
/** A change through the confirmation window, as the owner's buttons do it. */
const change = async (type: string, params: object, ids: object = { customerId: ahmed }) => {
  const c = await post('/voice/actions', { type, params, ...ids });
  if (c.status !== 'awaiting_confirmation') return c;
  await post(`/voice/commands/${c.id}/confirm`, {}, 202);
  return get(`/voice/commands/${c.id}`);
};
const sell = async (qty: number) => (await post('/invoices', { customerId: ahmed, items: [{ productId: potato, qty }] }))._id as string;
const pay = async (amount: number) => (await post('/payments', { customerId: ahmed, amount }))._id as string;
const ledger = () => get(`/customers/${ahmed}/ledger`);
const stock = async () => (await get('/products')).items[0].stockQty;

beforeAll(() => { setAiClient(mockClient); registerConsumers(); });
beforeEach(async () => {
  const phone = newPhone();
  shop = (await onboardedOwner()).auth;
  shopId = (await get('/me')).business.id;
  ahmed = (await post('/customers', { name: 'احمد', phone }))._id;
  potato = (await post('/products', { name: 'آلو', unit: 'kg', price: 100, stockQty: 50 }))._id;
  buyer = { Authorization: `Bearer ${(await login('customer', phone)).accessToken}` };
  stranger = { Authorization: `Bearer ${(await login('customer')).accessToken}` };
});

describe('the account', () => {
  it('shows this month with a running balance, newest first', async () => {
    await sell(5); await pay(200); await sell(3);
    const l = await ledger();
    expect(l).toMatchObject({ due: 600, took: 800, gave: 200, customer: { name: 'احمد' } });
    expect(l.entries.map((e: any) => [e.kind, e.amount, e.balance])).toEqual([['bill', 300, 600], ['payment', -200, 300], ['bill', 500, 500]]);
    expect((await get('/chats')).items[0].due).toBe(600);
  });
  it('keeps promise date, address and family, and who took the items', async () => {
    await call('patch', shop, `/customers/${ahmed}`, { promiseDate: '2099-01-05', address: 'گلی 5', family: ['علی'] });
    const id = await sell(1);
    await call('patch', shop, `/invoices/${id}/taken-by`, { takenBy: 'علی' });
    expect(await ledger()).toMatchObject({ customer: { promiseDate: '2099-01-05', address: 'گلی 5', family: ['علی'] }, entries: [{ by: 'علی' }] });
  });
  it('another shop cannot read, cancel or change it', async () => {
    const id = await sell(1), other = (await onboardedOwner('Other')).auth;
    await get(`/customers/${ahmed}/ledger`, other, 404);
    await call('patch', other, `/invoices/${id}/taken-by`, { takenBy: 'x' }, 404);
    expect(await post('/voice/actions', { type: 'invoice.cancel', params: { reason: 'x' }, entryId: id }, 201, other)).toMatchObject({ status: 'rejected', message: { code: 'NOTHING_TO_CANCEL' } });
    expect((await ledger()).due).toBe(100);
  });
});

describe('an old balance', () => {
  it('is owed and paid first, but is no sale and touches no stock; only one', async () => {
    const bill = await sell(2);
    expect((await change('khata.opening', { amount: 5000 })).status).toBe('executed');
    expect((await get('/reports/daily-sales')).salesTotal).toBe(200);
    expect(await stock()).toBe(48);
    await pay(5000);
    expect((await get(`/invoices/${bill}`)).balance).toBe(200);
    expect(await change('khata.opening', { amount: 10 })).toMatchObject({ status: 'rejected', message: { code: 'OPENING_EXISTS' } });
    expect((await ledger()).due).toBe(200);
  });
});

describe('cancelling', () => {
  it('a bill: balance and stock go back, both entries stay, and only once', async () => {
    const id = await sell(5);
    expect(await stock()).toBe(45);
    expect((await change('invoice.cancel', { reason: 'غلطی' }, { entryId: id })).status).toBe('executed');
    expect(await stock()).toBe(50);
    const l = await ledger();
    expect(l).toMatchObject({ due: 0, took: 0 });
    expect(l.entries).toMatchObject([{ kind: 'cancel', amount: -500, balance: 0, reason: 'غلطی', of: 'invoice' }, { kind: 'bill', amount: 500, cancelled: true }]);
    expect((await get('/reports/daily-sales'))).toMatchObject({ salesTotal: 0, invoiceCount: 0 });
    expect((await change('invoice.cancel', { reason: 'x' }, { entryId: id })).status).toBe('rejected');
    expect(await stock()).toBe(50);
  });
  it('confirming a cancel three times at once cancels once', async () => {
    const id = await sell(5);
    const [a, b] = [await post('/voice/actions', { type: 'invoice.cancel', params: { reason: 'x' }, entryId: id }), null];
    expect(b).toBeNull();
    await Promise.all([1, 2, 3].map(() => request(app).post(`/api/v1/voice/commands/${a.id}/confirm`).set(shop)));
    await memoryTransport.drain();
    expect(await stock()).toBe(50);
    expect((await ledger()).entries).toHaveLength(2);
  });
  it('a paid bill: the money moves to the other bill, and what is left pays the next one', async () => {
    const first = await sell(5); await pay(500);
    await sell(2);                                               // owes 200
    await change('invoice.cancel', { reason: 'واپس' }, { entryId: first });
    expect((await ledger()).due).toBe(-300);                     // 500 paid, 200 taken
    expect((await get('/chats')).items[0].due).toBe(-300);
    const next = await sell(4);
    expect(await get(`/invoices/${next}`)).toMatchObject({ paid: 300, balance: 100, status: 'partly_paid' });
    expect((await ledger()).due).toBe(100);
  });
  it('a payment: its bills are owed again; sums always agree', async () => {
    await sell(3); await sell(2);
    const p = await pay(400);
    expect((await get('/dashboard/summary')).dues.totalDue).toBe(100);
    expect((await change('payment.cancel', { reason: 'غلطی' }, { entryId: p })).status).toBe('executed');
    const l = await ledger();
    expect(l.due).toBe(500);
    expect((await get('/dashboard/summary')).dues.totalDue).toBe(500);
    expect((await get('/reports/daily-sales')).paymentsReceived).toBe(0);
    expect((await get(`/invoices?customerId=${ahmed}`)).items.every((i: any) => i.status === 'unpaid')).toBe(true);
  });
  it('a cash bill gives back stock and leaves the sales total', async () => {
    await post('/bills/lines', { productId: potato, qty: 4 });
    const bill = (await get('/bills')).open;
    await post(`/bills/${bill._id ?? bill.id}/cash`, { total: 400 }, 200);
    expect((await get('/reports/daily-sales'))).toMatchObject({ salesTotal: 400, paymentsReceived: 400 });
    await change('invoice.cancel', { reason: 'واپس' }, {});       // no entry and no customer: the last bill
    expect((await get('/reports/daily-sales'))).toMatchObject({ salesTotal: 0, paymentsReceived: 0 });
    expect(await stock()).toBe(50);
  });
  it('needs a reason', async () => {
    const id = await sell(1);
    await post('/voice/actions', { type: 'invoice.cancel', params: {}, entryId: id }, 400);
  });
});

describe('"I paid" is only a request', () => {
  const claim = (amount: number, status = 201, who = buyer) => post(`/portal/chats/${shopId}/paid`, { amount }, status, who);
  it('changes nothing until the owner accepts; accepting twice pays once', async () => {
    await sell(5);
    const c = await claim(300);
    expect(c).toMatchObject({ type: 'claim.paid', amount: 300, state: 'open' });
    expect((await ledger()).due).toBe(500);
    await claim(100, 409);                                       // one open request at a time
    expect((await change('claim.accept', {}, { customerId: ahmed, entryId: c.id })).status).toBe('executed');
    expect((await ledger()).due).toBe(200);
    expect(await change('claim.accept', {}, { customerId: ahmed, entryId: c.id })).toMatchObject({ status: 'rejected', message: { code: 'NO_CLAIM' } });
    expect((await ledger()).due).toBe(200);
  });
  it('writing the same payment by hand answers the request', async () => {
    await sell(5); await claim(300); await pay(300);
    expect((await get(`/chats/${ahmed}/messages`)).items.find((m: any) => m.type === 'claim.paid').state).toBe('accepted');
  });
  it('refused: the balance stays', async () => {
    await sell(5); await claim(300);
    expect((await change('claim.refuse', {})).status).toBe('executed');
    expect((await ledger()).due).toBe(500);
  });
  it('not more than the balance, and not by a stranger', async () => {
    await sell(1);
    await claim(101, 409);
    await claim(50, 404, stranger);
    await claim(-5, 400);
  });
});

describe('voice messages and seen ticks', () => {
  const send = (url: string, auth: Auth, body = wav(1)) => request(app).post(`/api/v1${url}`).set(auth).attach('audio', body, { filename: 'a.wav', contentType: 'audio/wav' });
  it('each side hears the other; nobody else can', async () => {
    await sell(1);
    const mine = await send(`/portal/chats/${shopId}/voice`, buyer).expect(201);
    expect(mine.body).toMatchObject({ type: 'voice', seconds: 1, from: 'customer' });
    const heard = await request(app).get(`/api/v1/chats/voice/${mine.body.id}`).set(shop).expect(200);
    expect(heard.headers['content-type']).toBe('audio/wav');
    expect(Buffer.compare(heard.body, wav(1))).toBe(0);
    await get(`/portal/chats/voice/${mine.body.id}`, stranger, 404);
    await get(`/chats/voice/${mine.body.id}`, (await onboardedOwner('Other')).auth, 404);
    const reply = await send(`/chats/${ahmed}/voice`, shop).expect(201);
    await request(app).get(`/api/v1/portal/chats/voice/${reply.body.id}`).set(buyer).expect(200);
    await send(`/portal/chats/${shopId}/voice`, stranger).expect(404);
    await send(`/chats/${ahmed}/voice`, shop, Buffer.from('not audio')).expect(422);
  });
  it('a message shows that it was seen', async () => {
    const m = await post(`/chats/${ahmed}/messages`, { text: 'سلام' });
    expect(m.seen).toBe(false);
    await post(`/portal/chats/${shopId}/read`, {}, 200, buyer);
    expect((await get(`/chats/${ahmed}/messages`)).items[0].seen).toBe(true);
  });
});

describe('by voice, in every language', () => {
  const LANGS = ['ur', 'pa', 'ps', 'sd', 'skr', 'en'] as const;
  const find = (type: string, field?: string) => sentences.find((s) => s.actions[0].type === type && (!field || field in s.actions[0].params))!;
  it.each(LANGS)('%s', async (L) => {
    const say = async (type: string, field?: string) => {
      const c = await post('/voice/commands', { text: (find(type, field).say as Record<string, string>)[L], language: L }, 202);
      const now = await get(`/voice/commands/${c.id}`);
      if (now.status !== 'awaiting_confirmation') return now;
      await post(`/voice/commands/${c.id}/confirm`, {}, 202);
      return get(`/voice/commands/${c.id}`);
    };
    const ok = async (type: string, field?: string) => expect((await say(type, field)).status, type).toBe('executed');
    await ok('khata.opening');
    await ok('customer.update', 'promiseDate'); await ok('customer.update', 'familyName'); await ok('customer.update', 'address');
    await sell(5); await ok('invoice.cancel');
    await pay(100); await ok('payment.cancel');
    await post(`/portal/chats/${shopId}/paid`, { amount: 1000 }, 201, buyer); await ok('claim.refuse');
    await post(`/portal/chats/${shopId}/paid`, { amount: 1000 }, 201, buyer); await ok('claim.accept');
    expect(await say('customer.account')).toMatchObject({ status: 'answered', answer: [{ type: 'customer.account', data: { due: 4000 } }] });
    expect((await ledger()).customer).toMatchObject({ family: ['علی'], address: 'گلی نمبر پانچ' });
    await post('/bills/lines', { productId: potato, qty: 1 }); await ok('bill.khata', 'takenBy');
    expect((await ledger()).entries[0]).toMatchObject({ amount: 100, by: 'علی', balance: 4100 });
  });
});
