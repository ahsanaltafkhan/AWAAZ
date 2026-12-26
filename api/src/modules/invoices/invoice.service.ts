import { isValidObjectId, Types, type ClientSession } from 'mongoose';
import { Invoice, statusFor, type InvoiceStatus } from './invoice.model';
import { Customer } from '../customers/customer.model';
import { Product } from '../products/product.model';
import { Business } from '../businesses/business.model';
import { changeStock, takeStock } from '../products/product.service';
import { getContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { publishDomainEvent } from '../../platform/events';
import { inTransaction } from '../../platform/tx';
import { spendCredit } from '../khata/credit';

export interface InvoiceLineInput { productId?: string; name?: string; qty: number; unitPrice?: number }
export interface InvoiceInput { customerId: string; items: InvoiceLineInput[]; discount?: number; date?: Date; notes?: string; takenBy?: string; voiceCommandId?: string; allowShort?: boolean }

const tenantOid = () => new Types.ObjectId(getContext()!.tenantId);

export async function createInvoice(input: InvoiceInput) {
  const customer = isValidObjectId(input.customerId) ? await Customer.findById(input.customerId).lean() : null;
  if (!customer) throw Errors.notFound('Customer');

  // Resolve every line before touching the database.
  const lines: SaleLine[] = [];
  for (const l of input.items) {
    if (l.productId) {
      const p = isValidObjectId(l.productId) ? await Product.findById(l.productId).lean() : null;
      if (!p) throw Errors.notFound('Product');
      const unitPrice = l.unitPrice ?? p.price;
      if (unitPrice === undefined || unitPrice === null) throw new AppError(422, 'PRICE_REQUIRED', `Price of ${p.name} is not known`, { product: p.name });
      lines.push({ productId: p._id, name: p.name, qty: l.qty, unitPrice, lineTotal: Math.round(l.qty * unitPrice) });
    } else {
      if (!l.name) throw Errors.badRequest('Each item needs a product or a name');
      if (l.unitPrice === undefined) throw new AppError(422, 'PRICE_REQUIRED', `Price of ${l.name} is required`, { product: l.name });
      lines.push({ name: l.name, qty: l.qty, unitPrice: l.unitPrice, lineTotal: Math.round(l.qty * l.unitPrice) });
    }
  }
  const invoice = await inTransaction((session) => writeInvoice(session, { ...input, customer, lines }));
  await announceInvoice(invoice);
  return invoice;
}

export interface SaleLine { productId?: Types.ObjectId; name: string; qty: number; unitPrice: number; lineTotal: number; stockTaken?: number }   // stockTaken: an order already lowered the stock
export interface Sale {
  customer: { _id: Types.ObjectId; name: string; phone?: string | null } | null; lines: SaleLine[]; discount?: number; date?: Date; notes?: string; takenBy?: string; voiceCommandId?: string;
  cash?: boolean;         // paid in full at the counter
  allowShort?: boolean;   // sell more than the stock says: the stock then goes to zero, never below
}
/** Writes the invoice and lowers the stock, inside the caller's transaction. */
export async function writeInvoice(session: ClientSession, sale: Sale) {
  const { customer, lines, discount = 0 } = sale;
  const subtotal = lines.reduce((a, l) => a + l.lineTotal, 0);
  if (discount > subtotal) throw new AppError(422, 'DISCOUNT_TOO_LARGE', 'Discount cannot be more than the bill');
  const total = subtotal - discount;
  const paid = sale.cash ? total : 0;
  // Atomic per-business counter => unique, gap-free numbers even under concurrency.
  const biz = await Business.findOneAndUpdate({ _id: tenantOid() }, { $inc: { invoiceSeq: 1 } }, { new: true, session });
  const invoiceNumber = `INV-${String(biz!.invoiceSeq).padStart(6, '0')}`;
  const _id = new Types.ObjectId();
  const items = [];
  for (const l of lines) {
    const ref = { reason: invoiceNumber, refType: 'invoice' as const, refId: _id, session };
    const stockTaken = !l.productId ? undefined : l.stockTaken !== undefined ? l.stockTaken : sale.allowShort ? await takeStock(l.productId, l.qty, ref) : (await changeStock(l.productId, -l.qty, 'sale', ref), l.qty);
    items.push({ ...l, stockTaken });
  }
  const [inv] = await Invoice.create([{
    _id, invoiceNumber, customerId: customer?._id, customerName: customer?.name, customerPhone: customer?.phone, businessName: biz!.name,
    items, subtotal, discount, total, paid, balance: total - paid, cashPaid: paid, status: statusFor(total, paid),
    date: sale.date ?? new Date(), notes: sale.notes, takenBy: sale.takenBy, voiceCommandId: sale.voiceCommandId,
  }], { session });
  if (!customer || sale.cash || !(await spendCredit(session, customer._id))) return inv.toObject();
  return (await Invoice.findById(_id).session(session).lean())!;   // paid from money the customer had left
}
/** After the transaction: tells the chat, the audit log, the cache and the open screens. */
export const announceInvoice = (inv: { _id: Types.ObjectId; invoiceNumber: string; customerId?: Types.ObjectId | null; customerPhone?: string | null; total: number; items: { name: string; qty: number }[] }) =>
  publishDomainEvent('invoice.created', {
    invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber, customerId: inv.customerId ? String(inv.customerId) : null,
    customerPhone: inv.customerPhone ?? null, total: inv.total, items: inv.items.map((l) => ({ name: l.name, qty: l.qty })),
  });

export interface InvoiceQuery { status?: InvoiceStatus; customerId?: string; from?: Date; to?: Date; number?: string; limit?: number; skip?: number }

/**
 * Invoice list in ONE database round trip: the customer's current name/phone is joined with
 * $lookup instead of one extra query per invoice (no N+1). The tenant plugin prepends
 * { $match: { tenantId } }; the $lookup also matches tenantId so the join cannot cross tenants.
 */
export async function listInvoices(q: InvoiceQuery = {}) {
  const match: Record<string, unknown> = {};
  if (q.status) match.status = q.status;
  if (q.customerId) match.customerId = new Types.ObjectId(q.customerId);
  if (q.number) match.invoiceNumber = q.number.toUpperCase();
  if (q.from || q.to) match.date = { ...(q.from && { $gte: q.from }), ...(q.to && { $lt: q.to }) };
  const tid = tenantOid();
  return Invoice.aggregate([
    { $match: match },
    { $sort: { date: -1 } },
    { $skip: q.skip ?? 0 },
    { $limit: q.limit ?? 50 },
    { $lookup: {
      from: 'customers',
      let: { cid: '$customerId' },
      pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$_id', '$$cid'] }, { $eq: ['$tenantId', tid] }] } } }, { $project: { name: 1, phone: 1 } }],
      as: 'customer',
    } },
    { $set: { customer: { $first: '$customer' } } },
    { $project: { items: 0 } },
  ]);
}

export async function getInvoice(idOrNumber: string) {
  const filter = isValidObjectId(idOrNumber) ? { _id: idOrNumber } : { invoiceNumber: idOrNumber.toUpperCase() };
  return Invoice.findOne(filter).lean();
}

/** "Give Ahmed Rs 500 off his last bill": invoiceId, or the customer's most recent invoice with a balance. */
export async function applyDiscount(input: { amount: number; invoiceId?: string; customerId?: string }) {
  let inv;
  if (input.invoiceId) inv = isValidObjectId(input.invoiceId) ? await Invoice.findById(input.invoiceId) : null;
  else if (input.customerId) inv = await Invoice.findOne({ customerId: input.customerId, balance: { $gt: 0 } }).sort({ date: -1 });
  else throw Errors.badRequest('Say which bill or which customer');
  if (!inv) throw Errors.notFound('Unpaid invoice');
  if (input.amount > inv.balance) throw new AppError(422, 'DISCOUNT_TOO_LARGE', `Discount is more than the remaining Rs ${inv.balance}`, { balance: inv.balance });
  inv.discount += input.amount;
  inv.total -= input.amount;
  inv.balance = inv.total - inv.paid;
  inv.status = statusFor(inv.total, inv.paid);
  await inv.save();
  // The new total and items go with the event, so the customer gets the updated bill again.
  await publishDomainEvent('invoice.discounted', {
    invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber, customerId: String(inv.customerId), amount: input.amount, customerPhone: inv.customerPhone ?? null,
    total: inv.total, items: inv.items.map((l) => ({ name: l.name, qty: l.qty })),
  });
  return inv.toObject();
}

