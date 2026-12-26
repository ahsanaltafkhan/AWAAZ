// The end of the day: sales, who to collect from, undo, the cash drawer and the closing.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, onboardedOwner } from '../helpers';
import { registerConsumers } from '../../src/modules/events/consumers';
import { memoryTransport } from '../../src/platform/bus';
import { setAiClient } from '../../src/modules/voice/aiClient';
import { mockClient } from '../../src/modules/voice/mockClient';
import { CashEntry, DayClosing } from '../../src/modules/cash/cash.module';
import { Invoice } from '../../src/modules/invoices/invoice.model';
import { Payment } from '../../src/modules/payments/payment.module';
import { runWithTenant } from '../../src/platform/context';
import { dateOf } from '../../src/platform/time';

type Auth = { Authorization: string };
let shop: Auth, shopId: string, ahmed: string, potato: string;
const call = async (method: 'get' | 'post' | 'patch', url: string, body?: object, status = method === 'post' ? 201 : 200, auth = shop) => {
  const r = await request(app)[method](`/api/v1${url}`).set(auth).send(body);
  expect(r.status, `${url} ${JSON.stringify(r.body)}`).toBe(status);
  await memoryTransport.drain();
  return r.body;
};
const start = (type: string, params: object = {}, ids: object = {}) => call('post', '/voice/actions', { type, params, ...ids });
const change = async (type: string, params: object = {}, ids: object = {}) => {
  const c = await start(type, params, ids);
  if (c.status !== 'awaiting_confirmation') return c;
  await call('post', `/voice/commands/${c.id}/confirm`, {}, 202);
  return call('get', `/voice/commands/${c.id}`);
};
const today = (auth = shop) => call('get', '/reports/today', undefined, 200, auth);
const cashSale = async (qty: number) => { await call('post', '/bills/lines', { productId: potato, qty }); return change('bill.cash'); };
const khataSale = async (qty: number, customerId = ahmed) => (await call('post', '/invoices', { customerId, items: [{ productId: potato, qty }] }))._id as string;
const customer = async (name: string) => (await call('post', '/customers', { name }))._id as string;
/** Moves everything written so far one day back, as if it was done yesterday. */
const yesterday = () => runWithTenant(shopId, 'test', async () => {
  const back = (f: string) => [{ $set: { [f]: { $dateSubtract: { startDate: `$${f}`, unit: 'day', amount: 1 } } } }];
  const at = { timestamps: false, overwriteImmutable: true } as object;
  for (const [m, fields] of [[Invoice, ['date', 'createdAt']], [Payment, ['receivedAt', 'createdAt']], [CashEntry, ['createdAt']], [DayClosing, ['createdAt']]] as const) for (const f of fields) await (m as typeof Invoice).updateMany({}, back(f), at);
  for (const m of [CashEntry, DayClosing]) await (m as typeof CashEntry).updateMany({ date: dateOf('today') }, { date: dateOf('yesterday') });
});

beforeAll(() => { setAiClient(mockClient); registerConsumers(); });
beforeEach(async () => {
  shop = (await onboardedOwner()).auth;
  shopId = (await call('get', '/me')).business.id;
  ahmed = await customer('احمد');
  potato = (await call('post', '/products', { name: 'آلو', unit: 'kg', price: 100, stockQty: 500 }))._id;
});

describe('sales of the day', () => {
  it('shows cash and khata, yesterday, and seven days', async () => {
    await khataSale(3);
    await yesterday();
    await cashSale(5); await khataSale(2);
    const t = await today();
    expect(t.today).toMatchObject({ date: dateOf('today'), total: 700, cash: 500, khata: 200, bills: 2 });
    expect(t.yesterday).toMatchObject({ date: dateOf('yesterday'), total: 300, cash: 0, khata: 300 });
    expect(t.week.map((d: any) => d.total)).toEqual([0, 0, 0, 0, 0, 300, 700]);
  });
});

describe('who to collect from', () => {
  it('a promise for today or passed comes first, then the oldest debt; nobody who owes nothing', async () => {
    const [sana, bilal, imran] = [await customer('ثنا'), await customer('بلال'), await customer('عمران')];
    await khataSale(1, bilal);
    await yesterday();
    await khataSale(2, sana); await khataSale(3, imran); await khataSale(4);
    await call('patch', `/customers/${imran}`, { promiseDate: dateOf('today') });
    await call('patch', `/customers/${sana}`, { promiseDate: dateOf('tomorrow') });
    const t = await today();
    expect(t.collect[0]).toMatchObject({ name: 'عمران', due: 300, promised: true });
    expect(t.collect[1]).toMatchObject({ name: 'بلال', due: 100, promised: false, days: 1 });
    expect(t.collect.map((c: any) => c.name).sort()).toEqual(['احمد', 'بلال', 'ثنا', 'عمران'].sort());
    await call('post', '/payments', { customerId: imran, amount: 300 });
    expect((await today()).collect.map((c: any) => c.name)).not.toContain('عمران');
  });
});

describe('undo', () => {
  it('takes back a sale, a payment and money taken out, and both entries stay', async () => {
    await cashSale(2); await khataSale(5);
    await call('post', '/payments', { customerId: ahmed, amount: 200 });
    await change('cash.out', { amount: 50, reason: 'چائے' });
    const before = await today();
    expect(before.written.map((w: any) => [w.kind, w.amount])).toEqual([['out', 50], ['payment', 200], ['bill', 500], ['cash', 200]]);
    expect(before.drawer.expected).toBe(350);
    const id = (kind: string) => before.written.find((w: any) => w.kind === kind).id;
    await change('cash.cancel', {}, { entryId: id('out') });
    await change('payment.cancel', { reason: 'غلطی' }, { entryId: id('payment') });
    await change('invoice.cancel', { reason: 'غلطی' }, { entryId: id('cash') });
    const after = await today();
    expect(after.written.filter((w: any) => w.cancelled).map((w: any) => w.kind)).toEqual(['out', 'payment', 'cash']);
    expect(after.drawer).toMatchObject({ expected: 0 });
    expect(after.today).toMatchObject({ total: 500, cash: 0 });
    expect(await start('cash.cancel', {}, { entryId: id('out') })).toMatchObject({ status: 'rejected', message: { code: 'NOTHING_TO_CANCEL' } });
  });
});

describe('closing', () => {
  it('opening + cash sales + cash payments - cash taken out, and the difference', async () => {
    await change('cash.opening', { amount: 1000 });
    await cashSale(7); await khataSale(5);
    await call('post', '/payments', { customerId: ahmed, amount: 300 });
    await call('post', '/payments', { customerId: ahmed, amount: 100, method: 'bank' });   // not in the drawer
    await change('cash.out', { amount: 250 });
    expect((await today()).drawer).toMatchObject({ opening: 1000, sales: 700, payments: 300, out: 250, expected: 1750, counted: null });
    const c = await start('day.close', { amount: 1700 });
    expect(c.actions[0].drawer).toEqual({ expected: 1750, difference: -50 });
    expect((await today()).drawer.counted).toBeNull();                       // nothing is saved before the yes
    await call('post', `/voice/commands/${c.id}/confirm`, {}, 202);
    expect((await today()).drawer).toMatchObject({ expected: 1750, counted: 1700, difference: -50 });
  });
  it('one closing per day, also when it is confirmed twice at the same moment', async () => {
    const c = await start('day.close', { amount: 0 });                        // an empty drawer is an answer
    expect(c.status).toBe('awaiting_confirmation');
    const yes = () => request(app).post(`/api/v1/voice/commands/${c.id}/confirm`).set(shop).send({});
    await Promise.all([yes(), yes()]);
    await memoryTransport.drain();
    expect(await runWithTenant(shopId, 'test', async () => await DayClosing.countDocuments({}))).toBe(1);
    for (const type of ['day.close', 'cash.opening']) expect(await start(type, { amount: 5 })).toMatchObject({ status: 'rejected', message: { code: 'DAY_CLOSED' } });
  });
  it('the next day opens with what was counted and what moved after the closing', async () => {
    await cashSale(4);
    await change('day.close', { amount: 390 });
    await cashSale(1);
    await yesterday();
    expect((await today()).drawer).toMatchObject({ opening: 490, sales: 0, expected: 490, counted: null });
    await change('cash.opening', { amount: 600 });
    expect((await today()).drawer).toMatchObject({ opening: 600, expected: 600 });
  });
  it('another shop sees none of it and cannot undo it', async () => {
    await cashSale(2); await change('cash.out', { amount: 50 });
    const [out] = (await today()).written, other = (await onboardedOwner('Other')).auth;
    expect(await today(other)).toMatchObject({ today: { total: 0 }, written: [], collect: [], drawer: { expected: 0 } });
    expect(await call('post', '/voice/actions', { type: 'cash.cancel', params: {}, entryId: out.id }, 201, other)).toMatchObject({ status: 'rejected' });
  });
});

it.each(['ur', 'pa', 'ps', 'sd', 'skr', 'en'] as const)('works by voice in %s', async (language) => {
  await call('put' as 'post', '/business/language', { language }, 200);
  const { default: sentences } = await import('../../src/modules/voice/mockSentences.json');
  const say = async (type: string) => call('get', `/voice/commands/${(await call('post', '/voice/commands', { text: (sentences as any[]).find((s) => s.actions[0].type === type).say[language] }, 202)).id}`);
  const yes = async (type: string) => { const c = await say(type); expect(c.status, type).toBe('awaiting_confirmation'); await call('post', `/voice/commands/${c.id}/confirm`, {}, 202); };
  await khataSale(1);
  await yes('cash.opening'); await yes('cash.out'); await yes('cash.cancel');
  expect(await say('report.collect')).toMatchObject({ status: 'answered', answer: [{ data: [{ name: 'احمد', due: 100 }] }] });
  await yes('day.close');
  expect((await today()).drawer).toMatchObject({ opening: 2000, out: 0, expected: 2000, counted: 17110, difference: 15110 });
});
