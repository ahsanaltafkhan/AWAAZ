// The cash drawer and the closing of the day.
//   cash at opening + cash sales + cash payments - cash taken out = cash that should be there
// The opening is what the owner says, or what was counted at the last closing with everything that moved since.
import { Schema, isValidObjectId, model } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Invoice } from '../invoices/invoice.model';
import { Cancellation } from '../khata/khata.module';
import { Payment } from '../payments/payment.module';
import { AppError, Errors } from '../../platform/errors';
import { publishDomainEvent } from '../../platform/events';
import { dayRange, pktDate } from '../../platform/time';

const entrySchema = new Schema(
  {
    kind: { type: String, enum: ['opening', 'out', 'back'], required: true },   // back: cancels an `out`
    date: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    reason: { type: String, maxlength: 200 },
    refId: { type: Schema.Types.ObjectId },
    voiceCommandId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true },
);
entrySchema.plugin(tenantPlugin);
entrySchema.index({ tenantId: 1, createdAt: -1 });
entrySchema.index({ tenantId: 1, refId: 1 }, { unique: true, partialFilterExpression: { refId: { $exists: true } } });   // cancelled only once
export const CashEntry = model('CashEntry', entrySchema);

const money = { type: Number, required: true };
const closingSchema = new Schema(
  { date: { type: String, required: true }, opening: money, sales: money, payments: money, out: money, expected: money, counted: { ...money, min: 0 }, voiceCommandId: { type: Schema.Types.ObjectId } },
  { timestamps: true },
);
closingSchema.plugin(tenantPlugin);
closingSchema.index({ tenantId: 1, date: 1 }, { unique: true });   // one closing per day
export const DayClosing = model('DayClosing', closingSchema);

/** Cash that came in and went out between two moments. A cancelled entry counts when it was written, and its cash goes out when it was cancelled. */
async function moved(start: Date, end: Date) {
  const between = { $gte: start, $lt: end };
  const sum = async (from: any, field: string, match: object): Promise<number> => (await from.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: `$${field}` } } }]))[0]?.n ?? 0;
  const [sales, payments, returned, out, back] = await Promise.all([
    sum(Invoice, 'cashPaid', { date: between }), sum(Payment, 'amount', { receivedAt: between, method: 'cash' }), sum(Cancellation, 'cash', { createdAt: between }),
    sum(CashEntry, 'amount', { createdAt: between, kind: 'out' }), sum(CashEntry, 'amount', { createdAt: between, kind: 'back' }),
  ]);
  return { sales, payments, out: out + returned - back };
}

async function openingOf(date: string) {
  const said = await CashEntry.findOne({ kind: 'opening', date }).sort({ createdAt: -1 }).lean();
  if (said) return said.amount;
  const [closed, opened] = await Promise.all([
    DayClosing.findOne({ date: { $lt: date } }).sort({ date: -1 }).lean(), CashEntry.findOne({ kind: 'opening', date: { $lt: date } }).sort({ date: -1, createdAt: -1 }).lean(),
  ]);
  const last = closed && (!opened || closed.date >= opened.date) ? { amount: closed.counted, at: (closed as { createdAt?: Date }).createdAt! } : opened && { amount: opened.amount, at: dayRange(opened.date).start };
  if (!last) return 0;
  const m = await moved(last.at, dayRange(date).start);
  return last.amount + m.sales + m.payments - m.out;
}

/** What should be in the drawer. After the closing: what was saved. */
export async function drawer(date = pktDate()) {
  const c = await DayClosing.findOne({ date }).lean();
  if (c) return { opening: c.opening, sales: c.sales, payments: c.payments, out: c.out, expected: c.expected, counted: c.counted as number | null, difference: c.counted - c.expected };
  const { start, end } = dayRange(date);
  const [opening, m] = await Promise.all([openingOf(date), moved(start, end)]);
  return { opening, ...m, expected: opening + m.sales + m.payments - m.out, counted: null as number | null, difference: 0 };
}

const closed = () => new AppError(409, 'DAY_CLOSED', "Today's account is already closed");
export async function setOpening(input: { amount: number; voiceCommandId?: string }) {
  const date = pktDate();
  if (await DayClosing.exists({ date })) throw closed();
  const e = await CashEntry.create({ kind: 'opening', date, ...input });
  await publishDomainEvent('cash.opening', { amount: input.amount });
  return e;
}
export async function takeCash(input: { amount: number; reason?: string; voiceCommandId?: string }) {
  const e = await CashEntry.create({ kind: 'out', date: pktDate(), ...input });
  await publishDomainEvent('cash.out', { amount: input.amount, reason: input.reason });
  return e;
}
/** Money that was not really taken out: a cancelling entry, like every other mistake. */
export async function cancelCash({ id, voiceCommandId }: { id: string; voiceCommandId?: string }) {
  const of = isValidObjectId(id) ? await CashEntry.findOne({ _id: id, kind: 'out' }).lean() : null;
  if (!of) throw Errors.notFound('Entry');
  try {
    const e = await CashEntry.create({ kind: 'back', date: pktDate(), amount: of.amount, refId: of._id, voiceCommandId });
    await publishDomainEvent('cash.cancelled', { amount: of.amount });
    return e;
  } catch (err) { if ((err as { code?: number }).code === 11000) throw new AppError(409, 'ALREADY_CANCELLED', 'This entry is already cancelled'); throw err; }
}
/** The newest money taken out that is not cancelled. */
export async function lastCashOut(match: object = {}) {
  const gone = await CashEntry.distinct('refId', { kind: 'back' });
  return CashEntry.findOne({ $and: [{ kind: 'out', _id: { $nin: gone } }, match] }).sort({ createdAt: -1 }).lean();
}

/** Closes today with what the owner counted. The amount that should be there is worked out here, now. */
export async function closeDay(input: { counted: number; voiceCommandId?: string }) {
  const date = pktDate();
  const { difference: _d, counted: _c, ...d } = await drawer(date);
  if (_c !== null) throw closed();
  try {
    const c = await DayClosing.create({ date, ...d, ...input });
    await publishDomainEvent('day.closed', { date, expected: c.expected, counted: c.counted });
    return c;
  } catch (err) { if ((err as { code?: number }).code === 11000) throw closed(); throw err; }
}
