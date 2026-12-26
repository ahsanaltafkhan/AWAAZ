// Money of a customer that no bill uses yet. It exists only after a paid bill was cancelled.
// The next unpaid bill (oldest first) takes it, so a customer never has both a debt and money left.
import { Types, type ClientSession } from 'mongoose';
import { Invoice, statusFor } from '../invoices/invoice.model';
import { Payment } from '../payments/payment.module';

/** Uses the customer's left-over money for their unpaid bills. True if anything was used. */
export async function spendCredit(session: ClientSession, customerId: Types.ObjectId) {
  const payments = await Payment.find({ customerId, left: { $gt: 0 }, cancelledAt: null }).sort({ receivedAt: 1 }).session(session);
  if (!payments.length) return false;
  const bills = await Invoice.find({ customerId, balance: { $gt: 0 } }).sort({ date: 1 }).session(session);
  let used = false;
  for (const p of payments) {
    for (const b of bills) {
      const take = Math.min(p.left, b.balance);
      if (!take) continue;
      b.paid += take; b.balance -= take; b.status = statusFor(b.total, b.paid);
      p.left -= take;
      p.allocations.push({ invoiceId: b._id, invoiceNumber: b.invoiceNumber, amount: take });
      used = true;
    }
    if (used) await p.save({ session });
  }
  if (used) for (const b of bills) if (b.isModified()) await b.save({ session });
  return used;
}

/** What each customer owes: unpaid bills less money left over (negative: the shop owes them). */
export async function dues(by: 'customerId' | 'tenantId' = 'customerId', match: object = {}, options: object = {}): Promise<Map<string, number>> {
  const [bills, left] = await Promise.all([
    Invoice.aggregate([{ $match: { ...match, balance: { $gt: 0 } } }, { $group: { _id: `$${by}`, sum: { $sum: '$balance' } } }]).option(options),
    Payment.aggregate([{ $match: { ...match, left: { $gt: 0 }, cancelledAt: null } }, { $group: { _id: `$${by}`, sum: { $sum: '$left' } } }]).option(options),
  ]);
  const out = new Map<string, number>(bills.map((b) => [String(b._id), b.sum]));
  for (const l of left) out.set(String(l._id), (out.get(String(l._id)) ?? 0) - l.sum);
  return out;
}
export const dueOf = async (customerId: string) => (await dues('customerId', { customerId: new Types.ObjectId(customerId) })).get(customerId) ?? 0;
