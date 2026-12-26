// The khata: old balances, cancelled entries, and the account of one customer with its running balance.
// Nothing is ever deleted or edited. A mistake is fixed by a cancelling entry, and both stay visible.
import { Schema, Types, isValidObjectId, model } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Business } from '../businesses/business.model';
import { Customer } from '../customers/customer.model';
import { Invoice, statusFor } from '../invoices/invoice.model';
import { Payment } from '../payments/payment.module';
import { Product } from '../products/product.model';
import { changeStock } from '../products/product.service';
import { getContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { publishDomainEvent } from '../../platform/events';
import { pktDate } from '../../platform/time';
import { inTransaction } from '../../platform/tx';
import { spendCredit } from './credit';

const cancellationSchema = new Schema(
  {
    kind: { type: String, enum: ['invoice', 'payment'], required: true },
    refId: { type: Schema.Types.ObjectId, required: true },   // the bill or payment that was cancelled
    invoiceNumber: { type: String },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },   // none for a cash sale
    customerPhone: { type: String },
    amount: { type: Number, required: true, min: 0 },
    cash: { type: Number, required: true, min: 0 },           // cash that went back out of the drawer
    reason: { type: String, required: true, maxlength: 200 },
    voiceCommandId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true },
);
cancellationSchema.plugin(tenantPlugin);
cancellationSchema.index({ tenantId: 1, refId: 1 }, { unique: true });   // an entry can be cancelled only once
cancellationSchema.index({ tenantId: 1, customerId: 1, createdAt: 1 });
cancellationSchema.index({ tenantId: 1, createdAt: -1 });
export const Cancellation = model('Cancellation', cancellationSchema);

const already = () => new AppError(409, 'ALREADY_CANCELLED', 'This entry is already cancelled');
type Cancel = { id: string; reason: string; voiceCommandId?: string };
const announce = (c: { refId: unknown; kind: string; customerId?: unknown; customerPhone?: string | null; invoiceNumber?: string | null; amount: number; reason: string }) =>
  publishDomainEvent('entry.cancelled', {
    refId: String(c.refId), kind: c.kind, customerId: c.customerId ? String(c.customerId) : null, customerPhone: c.customerPhone ?? null,
    ...(c.kind === 'invoice' && { invoiceId: String(c.refId), invoiceNumber: c.invoiceNumber }), amount: c.amount, reason: c.reason,
  });

/** Cancels a bill: the debt goes, the items go back into stock, and money already paid on it goes to the other bills. */
export async function cancelInvoice({ id, reason, voiceCommandId }: Cancel) {
  const c = await inTransaction(async (session) => {
    const inv = isValidObjectId(id) ? await Invoice.findById(id).session(session) : null;
    if (!inv) throw Errors.notFound('Invoice');
    if (inv.status === 'cancelled') throw already();
    for (const l of inv.items) {
      const back = l.stockTaken ?? l.qty;
      if (l.productId && back > 0) await changeStock(l.productId, back, 'return', { reason: `cancelled ${inv.invoiceNumber}`, refType: 'invoice', refId: inv._id, session });
    }
    for (const p of await Payment.find({ 'allocations.invoiceId': inv._id, cancelledAt: null }).session(session)) {
      const [of, others] = [p.allocations.filter((a) => String(a.invoiceId) === String(inv._id)), p.allocations.filter((a) => String(a.invoiceId) !== String(inv._id))];
      p.left += of.reduce((s, a) => s + (a.amount ?? 0), 0);
      p.set('allocations', others);
      await p.save({ session });
    }
    inv.set({ status: 'cancelled', paid: 0, balance: 0 });
    await inv.save({ session });
    if (inv.opening) await Customer.updateOne({ _id: inv.customerId }, { $unset: { openingId: 1 } }, { session });
    const [done] = await Cancellation.create([{
      kind: 'invoice', refId: inv._id, invoiceNumber: inv.invoiceNumber, customerId: inv.customerId, customerPhone: inv.customerPhone, amount: inv.total, cash: inv.cashPaid, reason, voiceCommandId,
    }], { session });
    if (inv.customerId) await spendCredit(session, inv.customerId);
    return done.toObject();
  });
  await announce(c);
  return c;
}

/** Cancels a payment: the bills it had paid are owed again. */
export async function cancelPayment({ id, reason, voiceCommandId }: Cancel) {
  const c = await inTransaction(async (session) => {
    const p = isValidObjectId(id) ? await Payment.findById(id).session(session) : null;
    if (!p) throw Errors.notFound('Payment');
    if (p.cancelledAt) throw already();
    for (const a of p.allocations) {
      const inv = await Invoice.findById(a.invoiceId).session(session);
      if (!inv || !a.amount) continue;
      inv.paid -= a.amount; inv.balance += a.amount; inv.status = statusFor(inv.total, inv.paid);
      await inv.save({ session });
    }
    p.set({ cancelledAt: new Date(), left: 0 });
    await p.save({ session });
    const [done] = await Cancellation.create([{
      kind: 'payment', refId: p._id, customerId: p.customerId, customerPhone: p.customerPhone, amount: p.amount, cash: p.method === 'cash' ? p.amount : 0, reason, voiceCommandId,
    }], { session });
    await spendCredit(session, p.customerId);
    return done.toObject();
  });
  await announce(c);
  return c;
}

/** The balance from the paper khata. It is owed like a bill, but it is no sale and touches no stock. */
export async function openKhata(input: { customerId: string; amount: number; voiceCommandId?: string }) {
  const inv = await inTransaction(async (session) => {
    const _id = new Types.ObjectId();
    const customer = isValidObjectId(input.customerId) ? await Customer.findOneAndUpdate({ _id: input.customerId, openingId: null }, { openingId: _id }, { session }).lean() : null;
    if (!customer) {
      if (isValidObjectId(input.customerId) && await Customer.exists({ _id: input.customerId })) throw new AppError(409, 'OPENING_EXISTS', 'The old balance is already written');
      throw Errors.notFound('Customer');
    }
    const biz = await Business.findOneAndUpdate({ _id: getContext()!.tenantId }, { $inc: { invoiceSeq: 1 } }, { new: true, session });
    // It is the oldest debt, so it comes before every bill and is paid first.
    const first = await Invoice.findOne({ customerId: customer._id }).sort({ date: 1 }).session(session).lean();
    const [doc] = await Invoice.create([{
      _id, opening: true, invoiceNumber: `INV-${String(biz!.invoiceSeq).padStart(6, '0')}`, customerId: customer._id, customerName: customer.name, customerPhone: customer.phone, businessName: biz!.name,
      items: [], subtotal: input.amount, total: input.amount, balance: input.amount, status: 'unpaid', voiceCommandId: input.voiceCommandId,
      date: first ? new Date(first.date.getTime() - 1) : new Date(),
    }], { session });
    await spendCredit(session, customer._id);
    return doc.toObject();
  });
  await publishDomainEvent('khata.opening', { invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber, customerId: input.customerId, customerPhone: inv.customerPhone ?? null, amount: input.amount });
  return inv;
}

export interface Entry {
  id: string; kind: 'bill' | 'opening' | 'payment' | 'cancel'; at: Date; amount: number; balance: number;   // amount: + taken, - given
  number: string | null; items: { name: string; qty: number; unitPrice: number; lineTotal: number; image: string | null }[]; by: string | null; cancelled: boolean; reason: string | null;
  of: 'invoice' | 'payment' | null;   // what a cancelling entry cancelled
}
/** One customer's account. Every sum is made here, from all entries, never in the browser. */
export async function ledger(customerId: string, month?: string) {
  const customer = isValidObjectId(customerId) ? await Customer.findById(customerId).lean() : null;
  if (!customer) throw Errors.notFound('Customer');
  const [bills, payments, cancels] = await Promise.all([
    Invoice.find({ customerId: customer._id }).lean(), Payment.find({ customerId: customer._id }).lean(), Cancellation.find({ customerId: customer._id }).lean(),
  ]);
  const ids = [...new Set(bills.flatMap((b) => b.items.map((i) => i.productId).filter(Boolean).map(String)))];
  const image = new Map((await Product.find({ _id: { $in: ids } }, { image: 1 }).lean()).map((p) => [String(p._id), p.image ?? null]));
  const base = { number: null, items: [], by: null, cancelled: false, reason: null, of: null, balance: 0 };
  const all: Entry[] = [
    ...bills.filter((b) => b.total > (b.cashPaid ?? 0)).map((b) => ({
      ...base, id: String(b._id), kind: b.opening ? 'opening' as const : 'bill' as const, at: b.date, amount: b.total - (b.cashPaid ?? 0), number: b.invoiceNumber, by: b.takenBy ?? null, cancelled: b.status === 'cancelled',
      items: b.items.map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unitPrice, lineTotal: i.lineTotal, image: image.get(String(i.productId)) ?? null })),
    })),
    ...payments.map((p) => ({ ...base, id: String(p._id), kind: 'payment' as const, at: p.receivedAt, amount: -p.amount, cancelled: !!p.cancelledAt })),
    ...cancels.filter((c) => c.amount > c.cash || c.kind === 'payment').map((c) => ({
      ...base, id: String(c._id), kind: 'cancel' as const, at: (c as { createdAt?: Date }).createdAt!, amount: c.kind === 'invoice' ? -c.amount : c.amount, number: c.invoiceNumber ?? null, reason: c.reason, of: c.kind as Entry['of'],
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  let balance = 0;
  for (const e of all) e.balance = balance += e.amount;
  const monthOf = (e: Entry) => pktDate(e.at).slice(0, 7);
  const months = [...new Set(all.map(monthOf))].reverse();
  const shown = month ?? months[0] ?? pktDate().slice(0, 7);
  const entries = all.filter((e) => monthOf(e) === shown).reverse();
  const live = entries.filter((e) => !e.cancelled && e.kind !== 'cancel');   // an entry and its cancelling entry are together nothing
  return {
    customer: { id: String(customer._id), name: customer.name, phone: customer.phone ?? null, promiseDate: customer.promiseDate ?? null, address: customer.address ?? null, family: customer.family ?? [], hasOpening: !!customer.openingId },
    due: balance, month: shown, months, entries,
    took: live.reduce((s, e) => s + Math.max(0, e.amount), 0), gave: live.reduce((s, e) => s + Math.max(0, -e.amount), 0),
  };
}
