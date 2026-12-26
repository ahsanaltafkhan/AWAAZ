// The confirmation window: a spoken yes or no, saying one part again, and reading aloud.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import request from 'supertest';
import { app, onboardedOwner } from '../helpers';
import { config } from '../../src/config';
import { setAiClient } from '../../src/modules/voice/aiClient';
import { mockClient } from '../../src/modules/voice/mockClient';
import { setSpeaker, silence } from '../../src/modules/voice/speak';
import { AppError } from '../../src/platform/errors';
import { registerConsumers } from '../../src/modules/events/consumers';
import { memoryTransport } from '../../src/platform/bus';

type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let O: Owner;
const id: Record<string, string> = {};
const post = async (url: string, body: object, status = 200, o = O) => {
  const r = await request(app).post(`/api/v1${url}`).set(o.auth).send(body);
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  await memoryTransport.drain();
  return r.body;
};
const get = async (url: string) => (await request(app).get(`/api/v1${url}`).set(O.auth).expect(200)).body;
const answer = (cid: string, body: object, status = 200, o = O) => post(`/voice/commands/${cid}/answer`, body, status, o);
const pay = (amount = 100) => post('/voice/actions', { type: 'payment.record', params: { amount }, customerId: id.احمد }, 201);
const due = async () => (await get(`/invoices?customerId=${id.احمد}`)).items.reduce((s: number, i: any) => s + i.balance, 0);

beforeAll(() => { setAiClient(mockClient); registerConsumers(); });
afterAll(() => setSpeaker(null));
beforeEach(async () => {
  O = await onboardedOwner();
  for (const [name, price] of [['آلو', 80], ['انڈے', 30]] as const) id[name] = (await post('/products', { name, unit: name === 'آلو' ? 'kg' : 'piece', price, stockQty: 50 }, 201))._id;
  for (const name of ['احمد', 'ثنا']) id[name] = (await post('/customers', { name }, 201))._id;
  await post('/invoices', { customerId: id.احمد, items: [{ productId: id.آلو, qty: 10 }] }, 201);
});

describe('spoken yes and no', () => {
  it('yes saves once; no saves nothing', async () => {
    const no = await pay();
    expect(await answer(no.id, { text: 'نہیں' })).toMatchObject({ status: 'cancelled' });
    expect(await due()).toBe(800);
    const yes = await pay();
    await Promise.all([1, 2, 3].map(() => request(app).post(`/api/v1/voice/commands/${yes.id}/answer`).set(O.auth).send({ text: 'ہاں' })));
    await memoryTransport.drain();
    expect(await due()).toBe(700);
  });
  it('anything unclear is asked again and saves nothing', async () => {
    const c = await pay();
    for (const text of ['جی', 'ہاں لیکن پانچ سو', 'شاید']) expect((await answer(c.id, { text }, 422)).error.code).toBe('SAY_YES_OR_NO');
    expect(await get(`/voice/commands/${c.id}`)).toMatchObject({ status: 'awaiting_confirmation' });
    expect(await due()).toBe(800);
  });
  it('another shop cannot answer', async () => {
    const c = await pay(), other = await onboardedOwner('Other');
    await answer(c.id, { text: 'ہاں' }, 404, other);
    expect(await due()).toBe(800);
  });
});

describe('one part said again', () => {
  it('changes only that part, and nothing is saved until yes', async () => {
    const c = await pay(100);
    const changed = await answer(c.id, { part: '0:amount', text: '250' });
    expect(changed).toMatchObject({ status: 'awaiting_confirmation', actions: [{ params: { amount: 250 }, customer: { name: 'احمد' } }] });
    expect(await due()).toBe(800);
    await answer(c.id, { text: 'ہاں' });
    expect(await due()).toBe(550);
  });
  it('the customer of a khata sale, with the bill unchanged; then the quantity of one item', async () => {
    await post('/bills/lines', { productId: id.آلو, qty: 2 }, 201);
    await post('/bills/lines', { productId: id.انڈے, qty: 6 }, 201);
    const c = await post('/voice/actions', { type: 'bill.khata', customerId: id.احمد }, 201);
    expect(await answer(c.id, { part: '0:customerName', text: 'ثنا' })).toMatchObject({ status: 'awaiting_confirmation', actions: [{ customer: { id: id.ثنا }, total: 340 }] });
    expect(await answer(c.id, { part: '0:bill[1]', text: '5' })).toMatchObject({ actions: [{ customer: { id: id.ثنا }, total: 310, items: [{ qty: 2 }, { qty: 5 }] }] });
    await answer(c.id, { text: 'جی ہاں' });
    expect((await get(`/invoices?customerId=${id.ثنا}`)).items).toMatchObject([{ total: 310 }]);
  });
  it('an item of a spoken sale', async () => {
    const c = await post('/voice/actions', { type: 'invoice.create', params: { items: [{ productName: 'آلو', qty: 2 }, { productName: 'انڈے', qty: 6 }], paid: 'unpaid' }, customerId: id.احمد }, 201);
    expect(await answer(c.id, { part: '0:items[1]', text: '4' })).toMatchObject({ actions: [{ total: 280, items: [{ qty: 2 }, { qty: 4 }] }] });
  });
  it('an unclear answer or an unknown part keeps the question as it was', async () => {
    const c = await pay(100);
    expect((await answer(c.id, { part: '0:amount', text: 'پتہ نہیں' }, 422)).error.code).toBe('NOT_CLEAR');
    await answer(c.id, { part: '0:tenantId', text: '1' }, 400);
    await answer(c.id, { part: '5:amount', text: '1' }, 400);
    await answer(c.id, { text: 'ہاں' });
    expect(await due()).toBe(700);
  });
  it('an answer to a finished question is refused', async () => {
    const c = await pay();
    await answer(c.id, { text: 'ہاں' });
    await answer(c.id, { part: '0:amount', text: '1' }, 409);
    expect(await due()).toBe(700);
  });
});

describe('reading aloud', () => {
  beforeEach(() => fs.rm(config.SPEECH_DIR, { recursive: true, force: true }));
  it('keeps the audio of a repeated sentence', async () => {
    let made = 0;
    setSpeaker(async () => { made++; return silence; });
    const speak = () => request(app).post('/api/v1/voice/speak').set(O.auth).send({ text: 'کون سا گاہک؟' });
    const all = await Promise.all([speak(), speak()]);
    all.push(await speak());
    for (const r of all) { expect(r.status).toBe(200); expect(r.headers['content-type']).toBe('audio/wav'); }
    expect(made).toBe(1);
  });
  it('a failure is a clear error and is not kept', async () => {
    setSpeaker(async () => { throw new AppError(503, 'SPEECH_UNAVAILABLE', 'no'); });
    expect((await post('/voice/speak', { text: 'سلام' }, 503)).error.code).toBe('SPEECH_UNAVAILABLE');
    setSpeaker(async () => silence);
    await request(app).post('/api/v1/voice/speak').set(O.auth).send({ text: 'سلام' }).expect(200);
  });
  it('needs a logged-in owner and a short text', async () => {
    await request(app).post('/api/v1/voice/speak').send({ text: 'a' }).expect(401);
    await post('/voice/speak', { text: 'ا'.repeat(601) }, 400);
  });
});
