// Voice pipeline end to end through the API, with a scripted fake AI.
// (geminiClient has its own tests; here we test what the API does with ANY AI output.)
import fs from 'node:fs';
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app, onboardedOwner, login, newPhone, wav } from '../helpers';
import { config } from '../../src/config';
import { Payment } from '../../src/modules/payments/payment.module';
import { setAiClient, type PendingQuestion } from '../../src/modules/voice/aiClient';
import { checkWav } from '../../src/modules/voice/audio';
import { registerConsumers } from '../../src/modules/events/consumers';
import { memoryTransport, setTransport } from '../../src/platform/bus';
import { PendingAction, VoiceCommand } from '../../src/modules/voice/voice.model';
import { Invoice } from '../../src/modules/invoices/invoice.model';
import { Customer } from '../../src/modules/customers/customer.model';
import { AppError } from '../../src/platform/errors';
import { recentEvents } from '../../src/platform/events';
import { runWithTenant } from '../../src/platform/context';

/** Direct database checks run inside the test owner's tenant (the plugin refuses them otherwise). */
const tid = (o: { accessToken: string }) => JSON.parse(Buffer.from(o.accessToken.split('.')[1], 'base64url').toString()).tid as string;
const db = <T>(fn: () => PromiseLike<T>) => runWithTenant(tid(O), 'test-db', async () => await fn());

// ---- fake AI: the "text" we send is a key into this script
type Script = { intent: unknown; english?: string; clear?: boolean };
const script = new Map<string, Script>();
const seen: { pending?: PendingQuestion }[] = [];
let aiDown = false;
const SPOKEN = 'اسٹاک کتنا ہے';   // what the fake "hears" in any recording
let heardClearly = true;
setAiClient({
  async transcribe(wav) {
    checkWav(wav);
    return { transcript: SPOKEN, clear: heardClearly, model: 'fake' };
  },
  async translate(transcript) {
    if (aiDown) throw new AppError(503, 'AI_UNAVAILABLE', 'The voice service is not available');
    return { english: transcript, model: 'fake' };
  },
  async understand({ transcript, pending }) {
    seen.push({ pending });
    return { intent: script.get(pending ? `answer:${transcript}` : transcript)!.intent, model: 'fake' };
  },
});
registerConsumers();   // includes the voice consumers, and the chat cards that show the bill to the customer

const act = (type: string, params: object = {}) => ({ type, params });
const saleTo = (customerName: string, items: object[], paid = 'unpaid') => act('invoice.create', { customerName, items, paid });
const item = (productName: string, qty = 1, unitPrice: number | null = null) => ({ productName, qty, unitPrice });

type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let O: Owner;
const say = async (o: Owner, text: string, s: Script | unknown, extra: object = {}) => {
  script.set(text, (s as Script)?.intent !== undefined ? (s as Script) : { intent: s });
  const r = await request(app).post('/api/v1/voice/commands').set(o.auth).send({ text, ...extra }).expect(202);
  await memoryTransport.drain();
  return (await request(app).get(`/api/v1/voice/commands/${r.body.id}`).set(o.auth).expect(200)).body;
};
const confirm = async (o: Owner, id: string, status = 202) => {
  const r = await request(app).post(`/api/v1/voice/commands/${id}/confirm`).set(o.auth).expect(status);
  await memoryTransport.drain();
  return r;
};
const get = async (o: Owner, id: string) => (await request(app).get(`/api/v1/voice/commands/${id}`).set(o.auth)).body;
const choose = (o: Owner, id: string, optionId: string) => request(app).post(`/api/v1/voice/commands/${id}/choose`).set(o.auth).send({ optionId });
const post = (o: Owner, url: string, body: object) => request(app).post(`/api/v1/${url}`).set(o.auth).send(body).expect(201);

beforeAll(async () => {
  O = await onboardedOwner('Voice Store');
  // A sale only uses items in the inventory. These are the products the tests sell.
  await post(O, 'products', { name: 'dupatta', unit: 'piece', stockQty: 100 });            // no price: the app asks for it
  await post(O, 'products', { name: 'sewing machine', unit: 'piece', stockQty: 100 });
  await post(O, 'products', { name: 'Stitching', unit: 'piece', stockQty: 100 });
  await post(O, 'products', { name: 'tea', unit: 'piece', stockQty: 5, price: 120 });
});
afterEach(() => { aiDown = false; setTransport(memoryTransport); });

describe('questions are answered from MongoDB without confirmation', () => {
  it('pending dues', async () => {
    const c = await say(O, 'who owes', { actions: [act('report.pending_dues')] });
    expect(c.status).toBe('answered');
    expect(c.answer[0]).toMatchObject({ type: 'report.pending_dues', data: { totalDue: 0 } });
    expect(await db(() => PendingAction.countDocuments({ commandId: c.id }))).toBe(0);
  });
});

describe('a sale + payment in one sentence, for a new customer', () => {
  let id: string;
  it('asks whether to add the unknown customer', async () => {
    const c = await say(O, 'ahmed sale', { actions: [saleTo('Ahmed', [item('sewing machine', 1, 12000)]), act('payment.record', { customerName: 'Ahmed', amount: 2000, method: null })] });
    id = c.id;
    expect(c.status).toBe('needs_choice');
    expect(c.choice).toMatchObject({ entity: 'customer', query: 'Ahmed', options: [], allowNew: true, question: { code: 'NEW_CUSTOMER' } });
    expect(c.transcript).toBe('ahmed sale');
  });

  it('after "add new", shows the confirmation card and still writes nothing', async () => {
    const r = await choose(O, id, 'new').expect(200);
    expect(r.body.status).toBe('awaiting_confirmation');
    expect(r.body.actions).toMatchObject([
      { type: 'invoice.create', customer: { name: 'Ahmed', isNew: true }, items: [{ name: 'sewing machine', qty: 1, unitPrice: 12000, lineTotal: 12000 }], total: 12000 },
      { type: 'payment.record', customer: { name: 'Ahmed', isNew: true, due: 12000 }, params: { amount: 2000 } },
    ]);
    expect(new Date(r.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(await db(() => Invoice.countDocuments())).toBe(0);
    expect(await db(() => Customer.countDocuments({ name: 'Ahmed' }))).toBe(0);
  });

  it('executes on confirm: one new customer, an invoice, and the payment, with events', async () => {
    await confirm(O, id);
    const c = await get(O, id);
    expect(c.status).toBe('executed');
    expect(c.results.map((r: { type: string; ok: boolean }) => [r.type, r.ok])).toEqual([['invoice.create', true], ['payment.record', true]]);
    expect(await db(() => Customer.countDocuments({ name: 'Ahmed' }))).toBe(1);
    const inv = await db(() => Invoice.findOne({}).lean());
    expect(inv).toMatchObject({ total: 12000, paid: 2000, balance: 10000, status: 'partly_paid' });
    expect(String(inv!.voiceCommandId)).toBe(id);
    expect(recentEvents.slice(-2).map((e) => e.type)).toEqual(['invoice.created', 'payment.recorded']);
  });

  it('cannot be confirmed twice', async () => {
    const r = await confirm(O, id, 409);
    expect(r.body.error.code).toBe('NOT_AWAITING_CONFIRMATION');
    expect(await db(() => Invoice.countDocuments())).toBe(1);
  });
});

describe('bill amount and discount loop', () => {
  it('a bill of 1000 for an item priced 1200: the quantity is a decimal and the bill is 1000', async () => {
    await post(O, 'products', { name: 'Chai Amount', unit: 'piece', price: 1200, stockQty: 50 });
    const c = await say(O, 'bill of 1000 chai', { actions: [act('invoice.create', { customerName: 'Ahmed', items: [{ productName: 'Chai Amount', qty: null, unitPrice: null }], amount: 1000, paid: 'unpaid' })] });
    expect(c.status).toBe('awaiting_confirmation');
    expect(c.actions[0].items[0].qty).toBeCloseTo(0.833, 3);
    expect(c.actions[0].items[0].lineTotal).toBe(1000);
    expect(c.actions[0].total).toBe(1000);
  });

  it('after a discount the customer gets the discount and the updated bill again, with the new total', async () => {
    const cust = (await post(O, 'customers', { name: 'Discount Loop', phone: '03451230088' })).body._id;
    await post(O, 'invoices', { customerId: cust, items: [{ name: 'Stitch', qty: 1, unitPrice: 800 }] });
    await memoryTransport.drain();
    await request(app).post('/api/v1/invoices/discount').set(O.auth).send({ amount: 100, customerId: cust }).expect(200);
    await memoryTransport.drain();
    const msgs = (await request(app).get(`/api/v1/chats/${cust}/messages`).set(O.auth).expect(200)).body.items;
    expect(msgs.map((m: { type: string }) => m.type)).toEqual(expect.arrayContaining(['invoice.discounted']));
    const bills = msgs.filter((m: { type: string }) => m.type === 'invoice.created');
    expect(bills.at(-1).amount).toBe(700);
  });
});

describe('product and bill questions', () => {
  it('a new product with no unit or price is asked one by one', async () => {
    const q = await say(O, 'new product sugar', { actions: [act('product.create', { name: 'Sugar Asked' })] });
    expect(q.status).toBe('needs_clarification');
    expect(q.clarification.missing).toEqual(expect.arrayContaining(['unit', 'price']));
    expect(q.clarification.question).toMatchObject({ code: 'ASK_UNIT' });
    script.set('answer:kg', { intent: { actions: [act('product.create', { name: 'Sugar Asked', unit: 'kg' })] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'kg', replyTo: q.id }).expect(202);
    await memoryTransport.drain();
    const a = await get(O, r.body.id);
    expect(a.clarification).toMatchObject({ missing: ['price'], question: { code: 'ASK_PRICE' } });
  });

  it('a bill asks paid or to be paid; "paid" records the payment in full', async () => {
    await post(O, 'customers', { name: 'Paid Ask', phone: '03451230077' });
    const q = await say(O, 'bill, paid not said', { actions: [act('invoice.create', { customerName: 'Paid Ask', items: [item('dupatta', 1, 500)] })] });
    expect(q.clarification).toMatchObject({ missing: ['paid'], question: { code: 'ASK_PAID' } });
    script.set('answer:ادا ہو گیا', { intent: { actions: [act('invoice.create', { customerName: 'Paid Ask', items: [item('dupatta', 1, 500)], paid: 'paid' })] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'ادا ہو گیا', replyTo: q.id }).expect(202);
    await memoryTransport.drain();
    const a = await get(O, r.body.id);
    expect(a.status).toBe('awaiting_confirmation');
    await confirm(O, a.id);
    const done = await get(O, a.id);
    expect(done.results[0].ref.status).toBe('paid');
  });

  it('"to be paid" keeps the bill unpaid and records no payment', async () => {
    const q = await say(O, 'bill, later', { actions: [act('invoice.create', { customerName: 'Paid Ask', items: [item('dupatta', 1, 300)] })] });
    script.set('answer:بعد میں دوں گا', { intent: { actions: [act('invoice.create', { customerName: 'Paid Ask', items: [item('dupatta', 1, 300)], paid: 'unpaid' })] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'بعد میں دوں گا', replyTo: q.id }).expect(202);
    await memoryTransport.drain();
    await confirm(O, r.body.id);
    const done = await get(O, r.body.id);
    expect(done.results[0].ref.status).toBe('unpaid');
  });
});

describe('clarification: missing information is asked for, not guessed', () => {
  it('asks for the price, then completes with the answer', async () => {
    const c = await say(O, 'dupatta sale', { actions: [saleTo('Ahmed', [item('dupatta')])] });
    expect(c.status).toBe('needs_clarification');
    expect(c.clarification.question).toMatchObject({ code: 'ASK_PRICE', vars: { product: 'dupatta' } });

    script.set('answer:fifteen hundred', { intent: { actions: [saleTo('Ahmed', [item('dupatta', 1, 1500)])] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'fifteen hundred', replyTo: c.id }).expect(202);
    await memoryTransport.drain();
    const answered = await get(O, r.body.id);
    expect(seen.at(-1)!.pending).toMatchObject({ missing: ['items[0].unitPrice'], question: 'What is the price of dupatta?' });
    expect(answered.status).toBe('awaiting_confirmation');
    expect(answered.actions[0].items[0]).toMatchObject({ name: 'dupatta', unitPrice: 1500 });
    expect((await get(O, c.id)).status).toBe('superseded');
    await request(app).post(`/api/v1/voice/commands/${r.body.id}/cancel`).set(O.auth).expect(200);
  });

  it('asks again for an invalid value', async () => {
    const c = await say(O, 'negative', { actions: [act('payment.record', { customerName: 'Ahmed', amount: -50, method: null })] });
    expect(c).toMatchObject({ status: 'needs_clarification', clarification: { invalid: ['amount'], question: { code: 'REPEAT_FIELD' } } });
  });
});

describe('ambiguous names: the owner chooses', () => {
  it('two customers called Bilal -> pick one', async () => {
    const b1 = await post(O, 'customers', { name: 'Bilal', phone: '03451110001' });
    await post(O, 'customers', { name: 'Bilal', phone: '03451110002' });
    const c = await say(O, 'bilal sale', { actions: [saleTo('Bilal', [item('Stitching', 2, 500)])] });
    expect(c.status).toBe('needs_choice');
    expect(c.choice.options).toHaveLength(2);
    expect(c.choice.options[0].detail).toMatch(/…000[12]/);
    await choose(O, c.id, '0123456789abcdef01234567').expect(400);   // not an offered option
    const r = await choose(O, c.id, b1.body._id).expect(200);
    expect(r.body.status).toBe('awaiting_confirmation');
    expect(r.body.actions[0].customer).toMatchObject({ id: b1.body._id, name: 'Bilal' });
  });
});

describe('a customer saved in English letters', () => {
  it('is offered when the owner says the name in Urdu, never chosen silently', async () => {
    const imran = await post(O, 'customers', { name: 'Imran' });
    const c = await say(O, 'imran urdu', { actions: [saleTo('عمران', [item('Stitching', 1, 500)])] });
    expect(c).toMatchObject({ status: 'needs_choice', choice: { allowNew: true, options: [{ id: imran.body._id, label: 'Imran' }], question: { code: 'CHOOSE_CUSTOMER' } } });
    const r = await choose(O, c.id, imran.body._id).expect(200);
    expect(r.body.actions[0].customer).toMatchObject({ id: imran.body._id });
    await request(app).post(`/api/v1/voice/commands/${c.id}/cancel`).set(O.auth).expect(200);
  });
});

describe('business rules are checked before the confirmation card', () => {
  it('paying more than is owed', async () => {
    const c = await say(O, 'overpay', { actions: [act('payment.record', { customerName: 'Ahmed', amount: 999999, method: null })] });
    expect(c).toMatchObject({ status: 'rejected', message: { code: 'OVERPAYMENT', vars: { due: 10000 } } });
  });
  it('selling more than is in stock: the owner is warned and may still continue', async () => {
    const c = await say(O, 'too much tea', { actions: [saleTo('Ahmed', [item('tea', 10)])] });
    expect(c).toMatchObject({ status: 'awaiting_confirmation', notes: [{ code: 'LOW_STOCK', vars: { available: 5 } }] });
    await request(app).post(`/api/v1/voice/commands/${c.id}/cancel`).set(O.auth).expect(200);
  });
  it('a sale with no item asks which item, and offers the inventory list', async () => {
    const q = await say(O, 'bill of 1000, no item', { actions: [act('invoice.create', { customerName: 'Ahmed', items: [], paid: 'unpaid' })] });
    expect(q.status).toBe('needs_clarification');
    expect(q.clarification).toMatchObject({ missing: ['items'], question: { code: 'ASK_ITEMS' } });
    expect(q.clarification.options).toEqual(expect.arrayContaining(['dupatta', 'tea']));
  });
  it('an item that is not in the inventory is refused, and the list is offered; nothing is saved', async () => {
    const q = await say(O, 'bill with unknown item', { actions: [saleTo('Ahmed', [item('Mystery Cloth', 1, 300)])] });
    expect(q.status).toBe('needs_clarification');
    expect(q.clarification).toMatchObject({ missing: ['items[0].productName'], question: { code: 'NOT_IN_INVENTORY', vars: { name: 'Mystery Cloth' } } });
    expect(q.clarification.options).toEqual(expect.arrayContaining(['dupatta', 'tea']));
  });
  it('payment for someone who is not a customer', async () => {
    const c = await say(O, 'ghost', { actions: [act('payment.record', { customerName: 'Zubair', amount: 10, method: null })] });
    expect(c.message.code).toBe('NO_SUCH_CUSTOMER');
  });
});

describe('unrelated, unsupported and invalid AI output never execute', () => {
  it.each([
    ['weather', { actions: [act('unrelated')] }, 'UNRELATED'],
    ['tax', { actions: [act('unsupported', { request: 'file income tax' })] }, 'UNSUPPORTED'],
    ['bad type', { actions: [act('invoice.delete_all')] }, 'INVALID_INTENT'],
    ['extra field', { actions: [{ type: 'report.inventory', params: {}, run: 'rm -rf' }] }, 'INVALID_INTENT'],
    ['string amount', { actions: [act('payment.record', { customerName: 'Ahmed', amount: '500', method: null })] }, 'INVALID_INTENT'],
    ['garbage', { _raw: 'Sure! Here is the JSON' }, 'INVALID_INTENT'],
  ])('%s', async (text, intent, code) => {
    const before = await db(() => Invoice.countDocuments());
    const c = await say(O, text, { intent });
    expect(c).toMatchObject({ status: 'rejected', message: { code } });
    expect(await db(() => Invoice.countDocuments())).toBe(before);
    expect(await db(() => PendingAction.countDocuments({ commandId: c.id }))).toBe(0);
  });

  it('a question plus an unrelated remark: answers the question, notes the rest', async () => {
    const c = await say(O, 'mixed', { actions: [act('report.inventory'), act('unrelated')] });
    expect(c.status).toBe('answered');
    expect(c.notes[0].code).toBe('PART_IGNORED');
  });
});

describe('confirmation lifecycle', () => {
  const change = { actions: [act('product.update', { productName: 'Tea', price: 420 })] };

  it('only one of two simultaneous confirms executes', async () => {
    const c = await say(O, 'price', change);
    const [a, b] = await Promise.all([1, 2].map(() => request(app).post(`/api/v1/voice/commands/${c.id}/confirm`).set(O.auth)));
    await memoryTransport.drain();
    expect([a.status, b.status].sort()).toEqual([202, 409]);
    expect((await get(O, c.id)).results).toHaveLength(1);
  });

  it('expires: a late confirm is refused and nothing happens', async () => {
    const c = await say(O, 'price late', change);
    await db(() => PendingAction.updateOne({ commandId: c.id }, { expiresAt: new Date(Date.now() - 1000) }));
    await db(() => VoiceCommand.updateOne({ _id: c.id }, { expiresAt: new Date(Date.now() - 1000) }));
    const r = await confirm(O, c.id, 410);
    expect(r.body.error.code).toBe('CONFIRMATION_EXPIRED');
    expect((await get(O, c.id)).status).toBe('expired');
  });

  it('cancel; then confirm is refused', async () => {
    const c = await say(O, 'price cancel', change);
    await request(app).post(`/api/v1/voice/commands/${c.id}/cancel`).set(O.auth).expect(200);
    await confirm(O, c.id, 409);
    expect((await get(O, c.id)).status).toBe('cancelled');
  });

  it('a new command replaces an unconfirmed one (correction: "no, I meant ...")', async () => {
    const first = await say(O, 'tea 5000', { actions: [act('product.update', { productName: 'Tea', price: 5000 })] });
    const second = await say(O, 'tea 500', { actions: [act('product.update', { productName: 'Tea', price: 500 })] });
    expect((await get(O, first.id)).status).toBe('superseded');
    await confirm(O, first.id, 409);
    expect(second.status).toBe('awaiting_confirmation');
  });
});

describe('a new customer asks for the phone number', () => {
  it('asks for the phone number and saves nothing yet', async () => {
    const c = await say(O, 'new customer Ahsan Phone', { actions: [act('customer.create', { name: 'Ahsan Phone' })] });
    expect(c).toMatchObject({ status: 'needs_clarification', clarification: { missing: ['phone'], question: { code: 'ASK_PHONE' } } });
    expect(await db(() => Customer.exists({ name: 'Ahsan Phone' }))).toBeNull();
  });

  it('the spoken number is shown in the confirmation and saved after Confirm', async () => {
    const q = await say(O, 'new customer Ahsan Number', { actions: [act('customer.create', { name: 'Ahsan Number' })] });
    script.set('answer:03009990001', { intent: { actions: [act('customer.create', { name: 'Ahsan Number', phone: '03009990001' })] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: '03009990001', replyTo: q.id }).expect(202);
    await memoryTransport.drain();
    const c = await get(O, r.body.id);
    expect(c.status).toBe('awaiting_confirmation');
    expect(c.actions[0].params.phone).toBe('+923009990001');   // validated and stored in +92 form; the card shows 0300...
    await confirm(O, c.id);
    expect(await db(() => Customer.findOne({ name: 'Ahsan Number' }).lean())).toMatchObject({ phone: '+923009990001' });
  });

  it('skip saves the customer without a number after Confirm', async () => {
    const q = await say(O, 'new customer Ahsan Skip', { actions: [act('customer.create', { name: 'Ahsan Skip' })] });
    await choose(O, q.id, 'skip').expect(200);
    const c = await get(O, q.id);
    expect(c.status).toBe('awaiting_confirmation');
    await confirm(O, q.id);
    const saved = await db(() => Customer.findOne({ name: 'Ahsan Skip' }).lean());
    expect(saved).not.toBeNull();
    expect(saved!.phone ?? null).toBeNull();
  });

  it('skip is refused for any other question, such as a missing price', async () => {
    const q = await say(O, 'dupatta no price', { actions: [saleTo('Ahmed', [item('dupatta')])] });
    expect(q.status).toBe('needs_clarification');
    await choose(O, q.id, 'skip').expect(409);
  });

  it('"new customer and a bill" in one sentence keeps both actions after the number', async () => {
    const q = await say(O, 'new customer and bill', { actions: [act('customer.create', { name: 'Ahsan Both' }), saleTo('Ahsan Both', [item('dupatta', 1, 500)])] });
    expect(q.status).toBe('needs_clarification');
    script.set('answer:03009990002', { intent: { actions: [act('customer.create', { name: 'Ahsan Both', phone: '03009990002' }), saleTo('Ahsan Both', [item('dupatta', 1, 500)])] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: '03009990002', replyTo: q.id }).expect(202);
    await memoryTransport.drain();
    const c = await get(O, r.body.id);
    expect(c.status).toBe('awaiting_confirmation');
    expect(c.actions).toHaveLength(2);
    expect(c.actions[0].params.phone).toBe('+923009990002');
    expect(c.actions[1].type).toBe('invoice.create');
  });
});

describe('the customer whose chat is open', () => {
  let chatC: string;
  beforeAll(async () => {
    chatC = (await post(O, 'customers', { name: 'Chat Customer', phone: '03451230001' })).body._id;
    await post(O, 'customers', { name: 'Bilal Open', phone: '03451230002' });
  });

  it('a bill, payment, reminder and message go to that customer, with no question', async () => {
    const bill = await say(O, 'open bill', { actions: [act('invoice.create', { items: [item('dupatta', 1, 500)], paid: 'unpaid' })] }, { customerId: chatC });
    expect(bill.status).toBe('awaiting_confirmation');
    expect(bill.actions[0].customer.name).toBe('Chat Customer');
    await confirm(O, bill.id);   // the bill now counts, so there are dues to pay and to remind about
    const pay = await say(O, 'open payment', { actions: [act('payment.record', { amount: 200, method: null })] }, { customerId: chatC });
    expect(pay.status).toBe('awaiting_confirmation');
    expect(pay.actions[0].customer.name).toBe('Chat Customer');
    const remind = await say(O, 'open reminder', { actions: [act('reminder.send', {})] }, { customerId: chatC });
    expect(remind.status).toBe('awaiting_confirmation');
    expect(remind.actions[0].customer.name).toBe('Chat Customer');
    const msg = await say(O, 'open message', { actions: [act('message.send', { text: 'ready' })] }, { customerId: chatC });
    expect(msg.status).toBe('awaiting_confirmation');
    expect(msg.actions[0].customer.name).toBe('Chat Customer');
  });

  it('a name that is said wins over the open chat', async () => {
    const r = await say(O, 'open but bilal', { actions: [saleTo('Bilal Open', [item('dupatta', 1, 300)])] }, { customerId: chatC });
    expect(r.status).toBe('awaiting_confirmation');
    expect(r.actions[0].customer.name).toBe('Bilal Open');
  });

  it('two customers with the same name: the open chat decides; with no chat, the app asks which one', async () => {
    const first = (await post(O, 'customers', { name: 'Twin Bilal', phone: '03451230011' })).body._id;
    await post(O, 'customers', { name: 'Twin Bilal', phone: '03451230012' });
    const open = await say(O, 'twin with chat', { actions: [saleTo('Twin Bilal', [item('dupatta', 1, 100)])] }, { customerId: first });
    expect(open.actions[0].customer.id).toBe(first);
    const asked = await say(O, 'twin without chat', { actions: [saleTo('Twin Bilal', [item('dupatta', 1, 100)])] });
    expect(asked.status).toBe('needs_choice');
    expect(asked.choice.options).toHaveLength(2);
  });

  it('a customerId of another shop is refused with 404', async () => {
    const other = await onboardedOwner('Other Shop');
    const theirs = (await post(other, 'customers', { name: 'Elsewhere', phone: '03451230021' })).body._id;
    await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'x', customerId: theirs }).expect(404);
  });

  it('assistant chat: asks which customer; an answer with an existing name does not ask for a phone', async () => {
    await post(O, 'customers', { name: 'Answer Customer', phone: '03451230031' });
    const q = await say(O, 'bill no chat', { actions: [act('invoice.create', { items: [item('dupatta', 1, 400)], paid: 'unpaid' })] });
    expect(q.status).toBe('needs_clarification');
    expect(q.clarification).toMatchObject({ missing: ['customerName'], question: { code: 'ASK_CUSTOMER' } });
    // The answer also comes back with a "new customer" action for the same name: that one is ignored.
    script.set('answer:Answer Customer', { intent: { actions: [act('customer.create', { name: 'Answer Customer' }), saleTo('Answer Customer', [item('dupatta', 1, 400)])] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'Answer Customer', replyTo: q.id }).expect(202);
    await memoryTransport.drain();
    const c = await get(O, r.body.id);
    expect(c.status).toBe('awaiting_confirmation');
    expect(c.actions).toHaveLength(1);
    expect(c.actions[0].customer.name).toBe('Answer Customer');
  });
});

describe('customers speak a message: speech to text only', () => {
  const countFiles = (dir: string): number => !fs.existsSync(dir) ? 0 : fs.readdirSync(dir, { withFileTypes: true })
    .reduce((n, e) => n + (e.isDirectory() ? countFiles(`${dir}/${e.name}`) : 1), 0);
  const customerDir = `${config.AUDIO_DIR}/customers`;
  const speech = (token: string | undefined, buf: Buffer = wav(), language = 'ur') => {
    const r = request(app).post('/api/v1/portal/speech');
    if (token) r.set({ Authorization: `Bearer ${token}` });
    return r.field('language', language).attach('audio', buf, { filename: 's.wav', contentType: 'audio/wav' });
  };

  it('a customer gets the transcript, and the recording is deleted', async () => {
    const c = await login('customer', newPhone());
    const before = countFiles(customerDir);
    const r = await speech(c.accessToken).expect(200);
    expect(r.body.transcript).toBe(SPOKEN);
    expect(countFiles(customerDir)).toBe(before);
  });

  it('an owner cannot use it, and a request without a login gets 401', async () => {
    await speech(O.accessToken).expect(403);
    await speech(undefined).expect(401);
  });

  it('a fake WAV, silence and unclear speech are refused', async () => {
    const c = await login('customer', newPhone());
    await speech(c.accessToken, Buffer.from('<script>fake</script>')).expect(422);
    await speech(c.accessToken, wav(2, 0)).expect(422);
    heardClearly = false;
    await speech(c.accessToken).expect(422);
    heardClearly = true;
  });

  it('the 11th recording within 10 minutes gets 429', async () => {
    const c = await login('customer', newPhone());
    for (let i = 0; i < 10; i++) await speech(c.accessToken).expect(200);
    await speech(c.accessToken).expect(429);
  });

  it('"I have paid" sent as a chat message changes no bill and no payment', async () => {
    const phone = newPhone();
    await post(O, 'customers', { name: 'Reply Customer', phone });
    await confirm(O, (await say(O, 'reply sale', { actions: [saleTo('Reply Customer', [item('dupatta', 1, 700)])] })).id);
    // The shop writes first, so the customer has a chat to reply in (as in chat.test.ts).
    const customerId = (await db(() => Customer.findOne({ name: 'Reply Customer' }).lean()))!._id;
    await request(app).post(`/api/v1/chats/${customerId}/messages`).set(O.auth).send({ text: 'your bill is ready' }).expect(201);
    const c = await login('customer', phone);
    const inv = await db(() => Invoice.findOne({}).sort({ createdAt: -1 }).lean());
    const state = () => db(() => Promise.all([Invoice.findById(inv!._id).lean(), Payment.countDocuments({})]));
    const [billBefore, paymentsBefore] = await state();
    await request(app).post(`/api/v1/portal/chats/${tid(O)}/messages`).set({ Authorization: `Bearer ${c.accessToken}` })
      .send({ text: `میں نے ادا کر دیا: ${inv!.invoiceNumber}` }).expect(201);
    const [billAfter, paymentsAfter] = await state();
    expect(billAfter!.balance).toBe(billBefore!.balance);
    expect(billAfter!.status).toBe(billBefore!.status);
    expect(paymentsAfter).toBe(paymentsBefore);
  });
});

describe('every catalogue action works by voice', () => {
  // Each row: what the "AI" returned -> expected outcome after confirming (for changes)
  beforeEach(async () => { await memoryTransport.drain(); });
  const changes: [string, object, (c: any) => void][] = [
    ['customer.create', act('customer.create', { name: 'Nadia', phone: '03001239876' }), (c) => expect(c.results[0].ref.name).toBe('Nadia')],
    ['customer.update', act('customer.update', { customerName: 'Nadia', newName: 'Nadia Khan', phone: null }), (c) => expect(c.results[0].ref.name).toBe('Nadia Khan')],
    ['product.create', act('product.create', { name: 'Sugar', unit: 'kg', price: 150, stockQty: 40 }), (c) => expect(c.results[0].ok).toBe(true)],
    ['product.update', act('product.update', { productName: 'sugar', price: 160, newName: null, unit: null }), (c) => expect(c.results[0].ref.price).toBe(160)],
    ['stock.add (existing)', act('stock.add', { productName: 'sugar', qty: 10, unitPrice: null }), (c) => expect(c.results[0].ref.stockQty).toBe(50)],
    ['stock.add (new product)', act('stock.add', { productName: 'Rice', qty: 25, unitPrice: 300 }), (c) => expect(c.results[0].ref.stockQty).toBe(25)],
    ['stock.reduce', act('stock.reduce', { productName: 'sugar', qty: 5, reason: 'damaged' }), (c) => expect(c.results[0].ref.stockQty).toBe(45)],
    ['stock.adjust', act('stock.adjust', { productName: 'sugar', qty: 44 }), (c) => expect(c.results[0].ref.stockQty).toBe(44)],
    ['invoice.create (catalogue price)', saleTo('Nadia Khan', [item('sugar', 4)]), (c) => expect(c.results[0].ref.total).toBe(640)],
    ['invoice.discount', act('invoice.discount', { customerName: 'Nadia Khan', amount: 40, invoiceNumber: null }), (c) => expect(c.results[0].ref.total).toBe(600)],
    ['payment.record', act('payment.record', { customerName: 'Nadia Khan', amount: 100, method: 'easypaisa' }), (c) => expect(c.results[0].ok).toBe(true)],
    ['reminder.send', act('reminder.send', { customerName: 'Nadia Khan' }), (c) => expect(c.results[0].ref.amountDue).toBe(500)],
    ['message.send', act('message.send', { customerName: 'Nadia Khan', text: 'آپ کا سامان تیار ہے' }), (c) => expect(c.results[0].ref.text).toBe('آپ کا سامان تیار ہے')],
  ];
  it.each(changes)('%s', async (label, action, check) => {
    const c = await say(O, `change ${label}`, { actions: [action] });
    expect(c.status).toBe('awaiting_confirmation');
    await confirm(O, c.id);
    const done = await get(O, c.id);
    expect(done.status, JSON.stringify(done.results ?? done.message)).toBe('executed');
    check(done);
  });

  const queries: [string, object, (d: any) => void][] = [
    ['customer.search', act('customer.search', { query: 'nadia' }), (d) => expect(d[0].name).toBe('Nadia Khan')],
    ['product.search', act('product.search', { query: 'sugar' }), (d) => expect(d[0].stockQty).toBe(40)],
    ['invoice.search', act('invoice.search', { customerName: 'Nadia Khan', status: null }), (d) => expect(d).toHaveLength(1)],
    ['invoice.get (last bill)', act('invoice.get', { invoiceNumber: null, customerName: 'Nadia Khan' }), (d) => expect(d.balance).toBe(500)],
    ['report.daily_sales', act('report.daily_sales', { date: 'today' }), (d) => expect(d.invoiceCount).toBeGreaterThan(0)],
    ['report.pending_dues', act('report.pending_dues'), (d) => expect(d.totalDue).toBeGreaterThan(0)],
    ['report.best_customer', act('report.best_customer', { period: 'month' }), (d) => expect(d.customers[0].customerName).toBe('Ahmed')],
    ['report.inventory', act('report.inventory'), (d) => expect(d.items.map((i: { name: string }) => i.name)).toContain('Rice')],
    ['report.daily_summary', act('report.daily_summary', { date: null }), (d) => expect(d.salesTotal).toBeGreaterThan(0)],
  ];
  it.each(queries)('%s', async (label, action, check) => {
    const c = await say(O, `query ${label}`, { actions: [action] });
    expect(c.status).toBe('answered');
    check(c.answer[0].data);
  });
});

describe('audio upload', () => {
  it('accepts audio, and deletes the file once interpreted', async () => {
    script.set(SPOKEN, { intent: { actions: [act('report.inventory')] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', wav(), { filename: 'c.wav', contentType: 'audio/wav' }).expect(202);
    const stored = await db(() => VoiceCommand.findById(r.body.id).lean());
    expect(fs.existsSync(stored!.audioPath!)).toBe(true);
    await memoryTransport.drain();
    const after = await db(() => VoiceCommand.findById(r.body.id).lean());
    expect(after).toMatchObject({ status: 'answered', input: 'audio' });
    expect(after!.audioPath).toBeUndefined();
    expect(after!.audioDeletedAt).toBeInstanceOf(Date);
    expect(fs.existsSync(stored!.audioPath!)).toBe(false);
  });
  it('a recording streamed in delayed chunks (as browsers send it) keeps the business context', async () => {
    // Regression: the tenant lookup ran inside busboy stream events, lost the request context and
    // crashed the process. Send the multipart body over a real socket in slow pieces.
    script.set(SPOKEN, { intent: { actions: [act('report.inventory')] } });
    const server = app.listen(0);
    const port = (server.address() as import('node:net').AddressInfo).port;
    const boundary = '----awaazTest';
    const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="rec.wav"\r\nContent-Type: audio/wav\r\n\r\n`);
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat([head, wav(6), tail]);
    const http = await import('node:http');
    const res = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const rq = http.request({ port, method: 'POST', path: '/api/v1/voice/commands',
        headers: { ...O.auth, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length } }, (r) => {
        let data = ''; r.on('data', (c) => (data += c)); r.on('end', () => resolve({ status: r.statusCode!, body: data }));
      });
      rq.on('error', reject);
      rq.flushHeaders();   // headers first; the body arrives in later socket reads, outside the request's original tick
      let off = 0;
      const pump = () => { if (off >= body.length) return rq.end(); rq.write(body.subarray(off, off + 16_384)); off += 16_384; setTimeout(pump, 5); };
      setTimeout(pump, 100);
    });
    server.close();
    expect(res.status).toBe(202);
    const stored = await db(() => VoiceCommand.findById(JSON.parse(res.body).id).lean());
    expect(stored!.audioPath).toContain(String(stored!.tenantId));
    await memoryTransport.drain();
  });
  it('unclear speech asks the owner to repeat', async () => {
    heardClearly = false;
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', wav(), { filename: 'c.wav', contentType: 'audio/wav' }).expect(202);
    await memoryTransport.drain();
    expect(await get(O, r.body.id)).toMatchObject({ status: 'needs_repeat', message: { code: 'NOT_CLEAR' }, transcript: SPOKEN });
    heardClearly = true;
  });
  it('rejects non-audio and oversized uploads', async () => {
    const t = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', Buffer.from('<script>'), { filename: 'x.html', contentType: 'text/html' }).expect(415);
    expect(t.body.error.code).toBe('AUDIO_TYPE_NOT_ALLOWED');
    const big = await request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', Buffer.alloc(2 * 1024 * 1024 + 1), { filename: 'b.wav', contentType: 'audio/wav' }).expect(413);
    expect(big.body.error.code).toBe('AUDIO_TOO_LARGE');
  });
  it('checks the real contents: a fake WAV, silence and a recording over 30 s are refused', async () => {
    const send = (b: Buffer) => request(app).post('/api/v1/voice/commands').set(O.auth).attach('audio', b, { filename: 'c.wav', contentType: 'audio/wav' }).expect(422);
    expect((await send(Buffer.from('MZ this is a program'))).body.error.code).toBe('BAD_AUDIO');
    expect((await send(wav(1, 0))).body.error.code).toBe('NO_SPEECH');
    expect((await send(wav(32))).body.error.code).toBe('BAD_AUDIO');
  });
  it('rejects unknown body fields and empty commands', async () => {
    await request(app).post('/api/v1/voice/commands').set(O.auth).send({}).expect(400);
    await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'x', tenantId: 'other' }).expect(400);
  });
});

describe('failures are clear and safe', () => {
  it('AI down -> command failed with a reason', async () => {
    aiDown = true;
    const c = await say(O, 'down', { actions: [act('report.inventory')] });
    expect(c).toMatchObject({ status: 'failed', message: { code: 'AI_UNAVAILABLE' } });
  });
  it('message broker down -> 503 for voice, other APIs keep working', async () => {
    setTransport({ publish: async () => { throw new Error('broker down'); }, subscribe: () => undefined });
    script.set('broker', { intent: { actions: [act('report.inventory')] } });
    const r = await request(app).post('/api/v1/voice/commands').set(O.auth).send({ text: 'broker' }).expect(503);
    expect(r.body.error.code).toBe('VOICE_UNAVAILABLE');
    await request(app).get('/api/v1/reports/pending-dues').set(O.auth).expect(200);
  });
});

describe('tenant isolation and roles', () => {
  it('another business cannot read, confirm, cancel or choose on my command', async () => {
    const B = await onboardedOwner('Other');
    const c = await say(O, 'iso', { actions: [act('product.update', { productName: 'Tea', price: 100 })] });
    await request(app).get(`/api/v1/voice/commands/${c.id}`).set(B.auth).expect(404);
    await request(app).post(`/api/v1/voice/commands/${c.id}/confirm`).set(B.auth).expect(404);
    await request(app).post(`/api/v1/voice/commands/${c.id}/cancel`).set(B.auth).expect(404);
    await request(app).post(`/api/v1/voice/commands/${c.id}/choose`).set(B.auth).send({ optionId: 'new' }).expect(404);
    const list = await request(app).get('/api/v1/voice/commands').set(B.auth).expect(200);
    expect(list.body.items).toHaveLength(0);
    expect((await get(O, c.id)).status).toBe('awaiting_confirmation');
  });
  it('a customer cannot use owner voice commands', async () => {
    const cust = await login('customer');
    await request(app).post('/api/v1/voice/commands').set({ Authorization: `Bearer ${cust.accessToken}` }).send({ text: 'x' }).expect(403);
  });
  it("a name matching another business's customer is not found", async () => {
    const B = await onboardedOwner('Other 2');
    const c = await say(B, 'b pays ahmed', { actions: [act('payment.record', { customerName: 'Ahmed', amount: 10, method: null })] });
    expect(c.message.code).toBe('NO_SUCH_CUSTOMER');
  });
});
