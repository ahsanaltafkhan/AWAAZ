// The chat between one shop and one customer.
//
// Two kinds of message live in the same collection, so a conversation is one simple list:
//   * text  : written by the owner (by voice) or by the customer (typed);
//   * voice : a recording of either side (voiceMessages.ts);
//   * claim.paid : the customer says they paid; the owner accepts or refuses it (claims.ts);
//   * cards : a bill, payment, discount, reminder, old balance or cancelled entry. The Kafka consumer group `awaaz-notifier`
//             creates them from domain events (cardFromEvent below).
// Nothing is sent over SMS or WhatsApp. Messages are stored in MongoDB and pushed with Socket.IO.
import { Router } from 'express';
import { Schema, model, isValidObjectId, Types } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Business } from '../businesses/business.model';
import { Customer } from '../customers/customer.model';
import { Invoice } from '../invoices/invoice.model';
import { Product } from '../products/product.model';
import { getContext, runWithTenant } from '../../platform/context';
import type { BusMessage } from '../../platform/bus';
import { publishDomainEvent } from '../../platform/events';
import { AppError, Errors } from '../../platform/errors';
import { dueOf, dues } from '../khata/credit';
import { openClaim, refuseClaim } from './claims';
import * as S from '../../platform/schemas';
import { emitToCustomer, emitToTenant, isOnline } from '../../platform/realtime';
import { parse } from '../../platform/validate';

export const CARD_TYPES = ['invoice.created', 'invoice.discounted', 'payment.recorded', 'reminder.sent', 'khata.opening', 'entry.cancelled', 'order.changed'] as const;
type Side = 'owner' | 'customer';
const other = (side: Side): Side => (side === 'owner' ? 'customer' : 'owner');

const messageSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerPhone: { type: String },     // lets the customer see it after logging in with this number
    businessName: { type: String },
    from: { type: String, enum: ['owner', 'customer'], required: true },
    type: { type: String, enum: ['text', 'voice', 'claim.paid', ...CARD_TYPES], required: true },
    text: { type: String, maxlength: 500 },
    seconds: { type: Number },           // voice only
    state: { type: String, enum: ['open', 'accepted', 'refused'] },   // claim.paid only
    amount: { type: Number },            // cards and claims
    invoiceId: { type: Schema.Types.ObjectId },
    invoiceNumber: { type: String },
    items: [{ _id: false, name: String, qty: Number, image: String }],
    orderChange: { type: String },       // order.changed only: the step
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
  invoiceStatus: invoice?.status ?? null, invoiceBalance: invoice?.balance ?? null, seconds: m.seconds ?? null, state: m.state ?? null, orderChange: m.orderChange ?? null, seen: !!m.readAt, createdAt: m.createdAt,
});

/** The owner says the money did not come: the request closes and no balance changes. */
export async function refusePaid(claimId: string) { push(await refuseClaim(claimId)); }

/** Live delivery to both sides of the conversation. */
function push(m: any) {
  emitToTenant(String(m.tenantId), 'message', view(m));
  if (m.customerPhone) emitToCustomer(m.customerPhone, 'message', view(m));
}

// ------------------------------------------------------------------ writing
/** A message of either side: text, a recording, or "I paid". Runs in the shop's tenant context, whoever wrote it. */
export async function sendMessage(input: { customerId: string; from: Side; text?: string; seconds?: number; paid?: number; before?: (m: any) => Promise<void> }) {
  const customer = isValidObjectId(input.customerId) ? await Customer.findById(input.customerId).lean() : null;
  if (!customer) throw Errors.notFound('Customer');
  const business = await Business.findById(getContext()!.tenantId, { name: 1 }).lean();
  const doc = new Message({
    customerId: customer._id, customerPhone: customer.phone, businessName: business?.name, from: input.from, text: input.text,
    ...(input.paid ? { type: 'claim.paid', amount: input.paid, state: 'open' } : input.seconds ? { type: 'voice', seconds: input.seconds } : { type: 'text' }),
  });
  await input.before?.(doc);   // the recording is saved first, so a message always has its audio
  const m = (await doc.save()).toObject();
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
  const images = new Map((await Product.find({ name: { $in: (p.items ?? []).map((i: { name: string }) => i.name) } }, { name: 1, image: 1 }).lean()).map((x) => [x.name, x.image]));
  const items = (p.items ?? []).map((i: { name: string; qty: number }) => ({ ...i, image: images.get(i.name) ?? undefined }));   // the customer cannot read the shop's items, so the picture is kept here
  const m = await Message.findOneAndUpdate(
    { eventId: msg.eventId },
    { $setOnInsert: {
      from: p.by ?? 'owner', type: msg.type, customerId: p.customerId, customerPhone: p.customerPhone ?? undefined, businessName: business?.name,
      orderChange: p.change, text: p.reason ?? p.note, amount: p.total ?? p.amount ?? p.amountDue, invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, items,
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
        amount: p.total, invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, items,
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
  const [customers, last, dueBy] = await Promise.all([
    Customer.find({}, { name: 1, phone: 1, promiseDate: 1, createdAt: 1 }).limit(500).lean(),
    Message.aggregate([{ $sort: { createdAt: -1 } }, { $group: { _id: '$customerId', last: { $first: '$$ROOT' }, unread: unreadFor('owner') } }]),
    dues(),
  ]);
  const lastBy = new Map(last.map((x) => [String(x._id), x]));
  const at = (c: any) => new Date(lastBy.get(String(c._id))?.last.createdAt ?? c.createdAt).getTime();
  return customers.sort((a, b) => at(b) - at(a)).map((c) => {
    const x = lastBy.get(String(c._id));
    return { id: String(c._id), name: c.name, phone: c.phone ?? null, due: dueBy.get(String(c._id)) ?? 0, promiseDate: c.promiseDate ?? null, online: isOnline(c.phone), unread: x?.unread ?? 0, last: x ? view(x.last) : null };
  });
}

/** Customer's chat list: every shop that has written to this phone number. */
async function customerChats() {
  const scope = { scope: 'customer' as const };
  const [shops, dueBy] = await Promise.all([
    Message.aggregate([{ $sort: { createdAt: -1 } }, { $group: { _id: '$tenantId', last: { $first: '$$ROOT' }, unread: unreadFor('customer') } }, { $sort: { 'last.createdAt': -1 } }]).option(scope as object),
    dues('tenantId', {}, scope),
  ]);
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
  const customerId = id(req.params.id, 'Customer');
  const r = await Message.updateMany({ customerId, from: 'customer', readAt: { $exists: false } }, { $set: { readAt: new Date() } });
  const phone = r.modifiedCount ? (await Customer.findById(customerId).lean())?.phone : null;
  if (phone) emitToCustomer(phone, 'message', { seen: true });   // the ticks change on the other side
  res.json({ updated: r.modifiedCount });
});

// ------------------------------------------------------------------ customer API (/portal/chats)
// The tenant plugin's customer scope forces { customerPhone: <verified phone> } on every query here.
export const asCustomer = { scope: 'customer' as const };
/** A customer can only reach a shop that saved their verified phone number. */
export async function shopChat(shopId: string) {
  const customer = await Customer.findOne({ tenantId: id(shopId, 'Shop') }).setOptions(asCustomer).lean();
  if (!customer) throw Errors.notFound('Shop');
  return { shopId, customerId: String(customer._id) };
}
const writeAsCustomer = async (shopId: string, message: { text?: string; paid?: number }) => {
  const chat = await shopChat(shopId);
  return runWithTenant(chat.shopId, getContext()!.requestId, async () => {
    if (message.paid) {
      const due = await dueOf(chat.customerId);
      if (message.paid > due) throw new AppError(409, due > 0 ? 'OVERPAYMENT' : 'NO_DUES', `You owe Rs ${Math.max(0, due)}`, { due });
      if (await openClaim(chat.customerId)) throw new AppError(409, 'CLAIM_OPEN', 'The shop has not answered your last request yet');
    }
    return sendMessage({ customerId: chat.customerId, from: 'customer', ...message });
  });
};
export const portalChatRouter = Router();
portalChatRouter.get('/', async (_req, res) => { res.json({ items: await customerChats() }); });
portalChatRouter.get('/:id/messages', async (req, res) => { res.json({ items: await conversation({ tenantId: id(req.params.id, 'Shop') }, asCustomer) }); });
portalChatRouter.post('/:id/messages', async (req, res) => {
  const { text } = parse(textBody, req.body);
  res.status(201).json(await writeAsCustomer(req.params.id, { text }));
});
// "I paid": only a request. The balance changes when the owner accepts it.
portalChatRouter.post('/:id/paid', async (req, res) => {
  const { amount } = parse(z.object({ amount: S.money }).strict(), req.body);
  res.status(201).json(await writeAsCustomer(req.params.id, { paid: amount }));
});
portalChatRouter.post('/:id/read', async (req, res) => {
  const r = await Message.updateMany({ tenantId: id(req.params.id, 'Shop'), from: 'owner', readAt: { $exists: false } }, { $set: { readAt: new Date() } }).setOptions(asCustomer);
  if (r.modifiedCount) emitToTenant(req.params.id, 'message', { seen: true });
  res.json({ updated: r.modifiedCount });
});
