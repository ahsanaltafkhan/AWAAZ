// The chat between one shop and one customer.
//
// Two kinds of message live in the same collection, so a conversation is one simple list:
//   * text  : written by the owner (by voice) or by the customer (typed);
//   * cards : a bill, payment, discount or reminder. The Kafka consumer group `awaaz-notifier`
//             creates them from domain events (cardFromEvent below).
// Nothing is sent over SMS or WhatsApp. Messages are stored in MongoDB and pushed with Socket.IO.
import { Router } from 'express';
import { Schema, model, isValidObjectId, Types } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Business } from '../businesses/business.model';
import { Customer } from '../customers/customer.model';
import { Invoice } from '../invoices/invoice.model';
import { getContext, runWithTenant } from '../../platform/context';
import type { BusMessage } from '../../platform/bus';
import { publishDomainEvent } from '../../platform/events';
import { Errors } from '../../platform/errors';
import { emitToCustomer, emitToTenant } from '../../platform/realtime';
import { parse } from '../../platform/validate';

export const CARD_TYPES = ['invoice.created', 'invoice.discounted', 'payment.recorded', 'reminder.sent'] as const;
type Side = 'owner' | 'customer';
const other = (side: Side): Side => (side === 'owner' ? 'customer' : 'owner');

const messageSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerPhone: { type: String },     // lets the customer see it after logging in with this number
    businessName: { type: String },
    from: { type: String, enum: ['owner', 'customer'], required: true },
    type: { type: String, enum: ['text', ...CARD_TYPES], required: true },
    text: { type: String, maxlength: 500 },
    amount: { type: Number },            // cards only
    invoiceId: { type: Schema.Types.ObjectId },
    invoiceNumber: { type: String },
    items: [{ _id: false, name: String, qty: Number }],
    eventId: { type: String },           // the Kafka event that made this card
    readAt: { type: Date },
  },
  { timestamps: true },
);
messageSchema.plugin(tenantPlugin);
messageSchema.index({ tenantId: 1, customerId: 1, createdAt: -1 });
messageSchema.index({ customerPhone: 1, tenantId: 1, createdAt: -1 });
// The same event delivered twice can never make two cards.
messageSchema.index({ tenantId: 1, eventId: 1 }, { unique: true, partialFilterExpression: { eventId: { $type: 'string' } } });
export const Message = model('Message', messageSchema);

const view = (m: any, invoice?: any) => ({
  id: String(m._id), businessId: String(m.tenantId), customerId: String(m.customerId), businessName: m.businessName ?? null,
  from: m.from as Side, type: m.type, text: m.text ?? null, amount: m.amount ?? null, items: m.items ?? [],
  invoiceId: m.invoiceId ? String(m.invoiceId) : null, invoiceNumber: m.invoiceNumber ?? null,
  invoiceStatus: invoice?.status ?? null, invoiceBalance: invoice?.balance ?? null, createdAt: m.createdAt,
});

/** Live delivery to both sides of the conversation. */
function push(m: any) {
  emitToTenant(String(m.tenantId), 'message', view(m));
  if (m.customerPhone) emitToCustomer(m.customerPhone, 'message', view(m));
}

// ------------------------------------------------------------------ writing
/** A text message. Runs in the shop's tenant context, whoever wrote it. */
export async function sendMessage(input: { customerId: string; from: Side; text: string }) {
  const customer = isValidObjectId(input.customerId) ? await Customer.findById(input.customerId).lean() : null;
  if (!customer) throw Errors.notFound('Customer');
  const business = await Business.findById(getContext()!.tenantId, { name: 1 }).lean();
  const m = (await Message.create({
    customerId: customer._id, customerPhone: customer.phone, businessName: business?.name, from: input.from, type: 'text', text: input.text,
  })).toObject();
  push(m);
  await publishDomainEvent('message.sent', { messageId: String(m._id), customerId: String(customer._id), from: input.from });
  return view(m);
}

/** Consumer (group awaaz-notifier) on domain.events: turns a bill, payment, ... into a chat card. */
export async function cardFromEvent(msg: BusMessage<any>) {
  if (!(CARD_TYPES as readonly string[]).includes(msg.type)) return;
  const p = msg.payload;
  if (!p.customerId) return;   // a cash sale without a customer has no chat
  const business = await Business.findById(msg.tenantId, { name: 1 }).lean();
  const m = await Message.findOneAndUpdate(
    { eventId: msg.eventId },
    { $setOnInsert: {
      from: 'owner', type: msg.type, customerId: p.customerId, customerPhone: p.customerPhone ?? undefined, businessName: business?.name,
      amount: p.total ?? p.amount ?? p.amountDue, invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, items: p.items ?? [],
    } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  push(m);
  // After a discount the customer also gets the bill again, with the new total and both answers.
  if (msg.type === 'invoice.discounted' && p.total != null) {
    const bill = await Message.findOneAndUpdate(
      { eventId: `${msg.eventId}:bill` },
      { $setOnInsert: {
        from: 'owner', type: 'invoice.created', customerId: p.customerId, customerPhone: p.customerPhone ?? undefined, businessName: business?.name,
        amount: p.total, invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, items: p.items ?? [],
      } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
    push(bill);
  }
}

// ------------------------------------------------------------------ reading
const unreadFor = (side: Side) => ({ $sum: { $cond: [{ $and: [{ $eq: ['$from', other(side)] }, { $not: ['$readAt'] }] }, 1, 0] } });

/** Owner's chat list: every customer with last message, unread count and dues. Three queries, no N+1. */
async function ownerChats() {
  const [customers, last, dues] = await Promise.all([
    Customer.find({}, { name: 1, phone: 1, createdAt: 1 }).limit(500).lean(),
    Message.aggregate([{ $sort: { createdAt: -1 } }, { $group: { _id: '$customerId', last: { $first: '$$ROOT' }, unread: unreadFor('owner') } }]),
    Invoice.aggregate([{ $match: { balance: { $gt: 0 } } }, { $group: { _id: '$customerId', due: { $sum: '$balance' } } }]),
  ]);
  const lastBy = new Map(last.map((x) => [String(x._id), x]));
  const dueBy = new Map(dues.map((x) => [String(x._id), x.due as number]));
  const at = (c: any) => new Date(lastBy.get(String(c._id))?.last.createdAt ?? c.createdAt).getTime();
  return customers.sort((a, b) => at(b) - at(a)).map((c) => {
    const x = lastBy.get(String(c._id));
    return { id: String(c._id), name: c.name, phone: c.phone ?? null, due: dueBy.get(String(c._id)) ?? 0, unread: x?.unread ?? 0, last: x ? view(x.last) : null };
  });
}

/** Customer's chat list: every shop that has written to this phone number. */
async function customerChats() {
  const scope = { scope: 'customer' as const };
  const [shops, dues] = await Promise.all([
    Message.aggregate([{ $sort: { createdAt: -1 } }, { $group: { _id: '$tenantId', last: { $first: '$$ROOT' }, unread: unreadFor('customer') } }, { $sort: { 'last.createdAt': -1 } }]).option(scope as object),
    Invoice.aggregate([{ $match: { balance: { $gt: 0 } } }, { $group: { _id: '$tenantId', due: { $sum: '$balance' } } }]).option(scope as object),
  ]);
  const dueBy = new Map(dues.map((x) => [String(x._id), x.due as number]));
  return shops.map((s) => ({ id: String(s._id), name: s.last.businessName ?? '', phone: null, due: dueBy.get(String(s._id)) ?? 0, unread: s.unread, last: view(s.last) }));
}

/** The newest 100 messages of one chat, oldest first, with the present status of each bill. */
async function conversation(filter: Record<string, unknown>, options: object = {}) {
  const rows = await Message.find(filter).setOptions(options).sort({ createdAt: -1 }).limit(100).lean();
  const ids = rows.map((m) => m.invoiceId).filter(Boolean);
  const bills = ids.length ? await Invoice.find({ _id: { $in: ids } }, { status: 1, balance: 1 }).setOptions(options).lean() : [];
  const billBy = new Map(bills.map((b) => [String(b._id), b]));
  return rows.reverse().map((m) => view(m, billBy.get(String(m.invoiceId))));
}

const textBody = z.object({ text: z.string().trim().min(1).max(500) }).strict();
const id = (v: string, what: string) => { if (!isValidObjectId(v)) throw Errors.notFound(what); return new Types.ObjectId(v); };

// ------------------------------------------------------------------ owner API (/chats)
export const chatRouter = Router();
chatRouter.get('/', async (_req, res) => { res.json({ items: await ownerChats() }); });
chatRouter.get('/:id/messages', async (req, res) => {
  const customerId = id(req.params.id, 'Customer');
  if (!(await Customer.exists({ _id: customerId }))) throw Errors.notFound('Customer');
  res.json({ items: await conversation({ customerId }) });
});
chatRouter.post('/:id/messages', async (req, res) => {
  res.status(201).json(await sendMessage({ customerId: req.params.id, from: 'owner', text: parse(textBody, req.body).text }));
});
chatRouter.post('/:id/read', async (req, res) => {
  const r = await Message.updateMany({ customerId: id(req.params.id, 'Customer'), from: 'customer', readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  res.json({ updated: r.modifiedCount });
});

// ------------------------------------------------------------------ customer API (/portal/chats)
// The tenant plugin's customer scope forces { customerPhone: <verified phone> } on every query here.
const asCustomer = { scope: 'customer' as const };
export const portalChatRouter = Router();
portalChatRouter.get('/', async (_req, res) => { res.json({ items: await customerChats() }); });
portalChatRouter.get('/:id/messages', async (req, res) => { res.json({ items: await conversation({ tenantId: id(req.params.id, 'Shop') }, asCustomer) }); });
portalChatRouter.post('/:id/messages', async (req, res) => {
  const { text } = parse(textBody, req.body);
  const businessId = id(req.params.id, 'Shop');
  // A customer can only write to a shop that already has a chat with their verified phone number.
  const chat = await Message.findOne({ tenantId: businessId }).setOptions(asCustomer).sort({ createdAt: -1 }).lean();
  if (!chat) throw Errors.notFound('Shop');
  const sent = await runWithTenant(String(businessId), getContext()!.requestId, () => sendMessage({ customerId: String(chat.customerId), from: 'customer', text }));
  res.status(201).json(sent);
});
portalChatRouter.post('/:id/read', async (req, res) => {
  const r = await Message.updateMany({ tenantId: id(req.params.id, 'Shop'), from: 'owner', readAt: { $exists: false } }, { $set: { readAt: new Date() } }).setOptions(asCustomer);
  res.json({ updated: r.modifiedCount });
});
