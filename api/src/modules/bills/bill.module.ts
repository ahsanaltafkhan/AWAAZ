// The bill being made at the counter. It is kept on the server, so closing the browser loses nothing.
// Until it is finished it is only a list: no stock, money or khata changes. Finishing writes the invoice,
// lowers the stock and closes the bill in ONE transaction, so a double click can never save it twice.
import { Router } from 'express';
import { Schema, Types, model, isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Customer } from '../customers/customer.model';
import { Invoice } from '../invoices/invoice.model';
import { announceInvoice, writeInvoice } from '../invoices/invoice.service';
import { Product } from '../products/product.model';
import { AppError, Errors } from '../../platform/errors';
import { inTransaction } from '../../platform/tx';
import { parse } from '../../platform/validate';
import * as S from '../../platform/schemas';

const billSchema = new Schema(
  {
    status: { type: String, enum: ['open', 'held', 'done'], required: true, default: 'open' },
    lines: [{
      productId: { type: Schema.Types.ObjectId, ref: 'Product' },   // absent for an item that is not in the shop's list
      name: { type: String, required: true, maxlength: 80 },
      qty: { type: Number, required: true, min: 0.001 },
      unitPrice: { type: Number, required: true, min: 0 },
    }],
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    given: { type: Number, min: 0 },                                 // what the customer handed over
    invoiceId: { type: Schema.Types.ObjectId },                      // set when finished
  },
  { timestamps: true },
);
billSchema.plugin(tenantPlugin);
billSchema.index({ tenantId: 1 }, { unique: true, partialFilterExpression: { status: 'open' }, name: 'one_open_bill' });
billSchema.index({ tenantId: 1, status: 1, updatedAt: -1 });
export const Bill = model('Bill', billSchema);

const MAX_LINES = 50;
const round = (n: number) => Math.round(n * 1000) / 1000;
export const lineTotal = (l: { qty: number; unitPrice: number }) => Math.round(round(l.qty) * l.unitPrice);
export const billTotal = (lines: { qty: number; unitPrice: number }[]) => lines.reduce((a, l) => a + lineTotal(l), 0);

// ------------------------------------------------------------------ reading
async function view(bill: any) {
  if (!bill) return { id: null, lines: [], total: 0, customer: null, given: null, change: null };
  const ids = bill.lines.map((l: any) => l.productId).filter(Boolean);
  const [products, customer] = await Promise.all([
    Product.find({ _id: { $in: ids } }, { image: 1, unit: 1, stockQty: 1 }).lean(),
    bill.customerId ? Customer.findById(bill.customerId, { name: 1 }).lean() : null,
  ]);
  const by = new Map(products.map((p) => [String(p._id), p]));
  const total = billTotal(bill.lines);
  return {
    id: String(bill._id),
    lines: bill.lines.map((l: any) => {
      const p = by.get(String(l.productId));
      return {
        id: String(l._id), productId: l.productId ? String(l.productId) : null, name: l.name, qty: round(l.qty), unitPrice: l.unitPrice, total: lineTotal(l),
        unit: p?.unit ?? null, image: p?.image ?? null, short: !!p && l.qty > p.stockQty, inStock: p?.stockQty ?? null,
      };
    }),
    total, customer: customer ? { id: String(customer._id), name: customer.name } : null,
    given: bill.given ?? null, change: bill.given != null && bill.given >= total ? bill.given - total : null,
  };
}
export const findOpenBill = () => Bill.findOne({ status: 'open' }).lean();
async function bills() {
  const [open, held] = await Promise.all([findOpenBill(), Bill.find({ status: 'held' }).sort({ updatedAt: -1 }).limit(20).lean()]);
  return { open: await view(open), held: await Promise.all(held.map(view)) };
}

// ------------------------------------------------------------------ the open bill
async function openBill() {
  for (let i = 0; ; i++) {
    try {
      return (await Bill.findOneAndUpdate({ status: 'open' }, { $setOnInsert: { lines: [] } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean())!;
    } catch (err) {
      if ((err as { code?: number }).code !== 11000 || i > 2) throw err;   // two first taps at the same moment: one made it, use that one
    }
  }
}

export interface NewLine { productId?: string; name?: string; qty: number; unitPrice?: number }
/** Adds to the bill. The same item again only raises its quantity. */
export async function addLine(input: NewLine) {
  const bill = await openBill();
  if (!input.productId) {
    if (!input.name || input.unitPrice === undefined) throw new AppError(422, 'PRICE_REQUIRED', 'An item that is not in the list needs a name and a price');
    if (bill.lines.length >= MAX_LINES) throw Errors.badRequest('The bill is full');
    await Bill.updateOne({ _id: bill._id, status: 'open' }, { $push: { lines: { name: input.name, qty: input.qty, unitPrice: input.unitPrice } } });
    return;
  }
  const p = await Product.findById(input.productId).lean();
  if (!p) throw Errors.notFound('Product');
  const unitPrice = input.unitPrice ?? p.price;
  if (unitPrice == null) throw new AppError(422, 'PRICE_REQUIRED', `Price of ${p.name} is not known`, { product: p.name });
  for (let i = 0; i < 3; i++) {
    const raised = await Bill.updateOne({ _id: bill._id, status: 'open', 'lines.productId': p._id }, { $inc: { 'lines.$.qty': input.qty }, ...(input.unitPrice !== undefined && { $set: { 'lines.$.unitPrice': unitPrice } }) });
    if (raised.matchedCount) return;
    if (bill.lines.length >= MAX_LINES) throw Errors.badRequest('The bill is full');
    const pushed = await Bill.updateOne({ _id: bill._id, status: 'open', 'lines.productId': { $ne: p._id } }, { $push: { lines: { productId: p._id, name: p.name, qty: input.qty, unitPrice } } });
    if (pushed.matchedCount) return;
  }
  throw new AppError(409, 'BILL_CHANGED', 'The bill changed. Please try again.');
}

/** Sets the quantity of one line; 0 takes it off the bill. */
export async function setLine(lineId: string, qty: number) {
  const r = qty > 0
    ? await Bill.updateOne({ status: 'open', 'lines._id': lineId }, { $set: { 'lines.$.qty': qty } })
    : await Bill.updateOne({ status: 'open', 'lines._id': lineId }, { $pull: { lines: { _id: new Types.ObjectId(lineId) } } });
  if (!r.matchedCount) throw Errors.notFound('Line');
}

export async function setBill(patch: { customerId?: string | null; given?: number | null }) {
  if (patch.customerId && !(await Customer.exists({ _id: patch.customerId }))) throw Errors.notFound('Customer');
  const bill = await openBill();
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null));
  const unset = Object.fromEntries(Object.entries(patch).filter(([, v]) => v === null).map(([k]) => [k, 1]));
  await Bill.updateOne({ _id: bill._id, status: 'open' }, { $set: set, $unset: unset });
}

export async function holdBill() {
  const r = await Bill.updateOne({ status: 'open', 'lines.0': { $exists: true } }, { status: 'held' });
  if (!r.matchedCount) throw emptyBill();
}
/** Opens a held bill (the newest one when none is named). A bill that was open is held in its place. */
export async function reopenBill(id?: string) {
  await inTransaction(async (session) => {
    const target = await Bill.findOne({ status: 'held', ...(id && { _id: id }) }).sort({ updatedAt: -1 }).session(session);
    if (!target) throw new AppError(404, 'NO_HELD_BILL', 'There is no held bill');
    await Bill.deleteOne({ status: 'open', lines: { $size: 0 } }).session(session);
    await Bill.updateOne({ status: 'open' }, { status: 'held' }).session(session);
    target.status = 'open';
    await target.save({ session });
  });
}
const emptyBill = () => new AppError(422, 'EMPTY_BILL', 'There is nothing on the bill');

// ------------------------------------------------------------------ finishing
/**
 * Cash: a paid bill, no customer needed. Khata: an unpaid bill in the customer's account.
 * `expectedTotal` is the amount the owner saw and confirmed: if the bill changed since then, nothing is saved.
 */
export async function finishBill(input: { billId: string; to: 'cash' | 'khata'; customerId?: string; takenBy?: string; expectedTotal?: number; voiceCommandId?: string }) {
  const { invoice, given, again } = await inTransaction(async (session) => {
    const bill = await Bill.findOneAndUpdate({ _id: input.billId, status: 'open' }, { status: 'done' }, { session, new: true });
    if (!bill) {
      // A second click: the bill is already saved, so the same invoice is the answer.
      const done = await Bill.findOne({ _id: input.billId, status: 'done' }).session(session).lean();
      const saved = done?.invoiceId ? await Invoice.findById(done.invoiceId).session(session).lean() : null;
      if (!saved) throw Errors.notFound('Bill');
      return { invoice: saved, given: done!.given, again: true };
    }
    if (!bill.lines.length) throw emptyBill();
    const total = billTotal(bill.lines);
    if (input.expectedTotal !== undefined && input.expectedTotal !== total) throw new AppError(409, 'BILL_CHANGED', 'The bill changed. Please check it again.');
    if (input.to === 'cash' && bill.given != null && bill.given < total) throw new AppError(422, 'GIVEN_TOO_SMALL', `The customer gave only Rs ${bill.given}`, { given: bill.given, total });
    const customerId = input.customerId ?? bill.customerId;
    const customer = customerId ? await Customer.findById(customerId).session(session).lean() : null;
    if (input.to === 'khata' && !customer) throw new AppError(422, 'CUSTOMER_REQUIRED', 'Choose a customer first');
    const inv = await writeInvoice(session, {
      customer, cash: input.to === 'cash', allowShort: true, voiceCommandId: input.voiceCommandId, takenBy: input.takenBy,
      lines: bill.lines.map((l) => ({ productId: l.productId ?? undefined, name: l.name, qty: round(l.qty), unitPrice: l.unitPrice, lineTotal: lineTotal(l) })),
    });
    bill.invoiceId = inv._id;
    await bill.save({ session });
    return { invoice: inv, given: bill.given, again: false };
  });
  if (!again) await announceInvoice(invoice);
  return { invoice, change: input.to === 'cash' && given != null ? given - invoice.total : null };
}

// ------------------------------------------------------------------ API
const lineSchema = z.object({ productId: S.objectId.optional(), name: S.name.optional(), qty: S.qty.default(1), unitPrice: S.moneyOrZero.optional() }).strict()
  .refine((l) => l.productId || l.name, 'Each item needs a product or a name');
export const billRouter = Router();
billRouter.get('/', async (_req, res) => { res.json(await bills()); });
billRouter.post('/lines', async (req, res) => { await addLine(parse(lineSchema, req.body)); res.status(201).json(await bills()); });
billRouter.patch('/lines/:id', async (req, res) => {
  const { qty } = parse(z.object({ qty: z.number().min(0).max(1_000_000) }).strict(), req.body);
  if (!isValidObjectId(req.params.id)) throw Errors.notFound('Line');
  await setLine(req.params.id, qty);
  res.json(await bills());
});
billRouter.patch('/open', async (req, res) => {
  await setBill(parse(z.object({ customerId: S.objectId.nullish(), given: S.moneyOrZero.nullish() }).strict(), req.body));
  res.json(await bills());
});
billRouter.post('/hold', async (_req, res) => { await holdBill(); res.json(await bills()); });
billRouter.post('/:id/reopen', async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw Errors.notFound('Bill');
  await reopenBill(req.params.id);
  res.json(await bills());
});
/** "Cash received". Selling into a khata goes through the confirmation instead (voice/actions). */
billRouter.post('/:id/cash', async (req, res) => {
  const { total } = parse(z.object({ total: S.moneyOrZero }).strict(), req.body);
  if (!isValidObjectId(req.params.id)) throw Errors.notFound('Bill');
  const r = await finishBill({ billId: req.params.id, to: 'cash', expectedTotal: total });
  res.json({ invoiceNumber: r.invoice.invoiceNumber, total: r.invoice.total, change: r.change });
});
