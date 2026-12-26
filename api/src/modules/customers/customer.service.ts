// Business logic lives in services so that both REST routes and the voice-action executor call
// exactly the same code. None of these functions takes a tenantId: the tenant plugin applies it.
import { isValidObjectId, model } from 'mongoose';
import { Customer } from './customer.model';
import { Errors } from '../../platform/errors';
import { escapeRegex, nameSound, normalizeName } from '../../platform/text';

export async function createCustomer(input: { name: string; phone?: string; notes?: string }) {
  if (input.phone && (await Customer.exists({ phone: input.phone }))) throw Errors.conflict('A customer with this phone already exists');
  return (await Customer.create(input)).toObject();
}

export async function searchCustomers(q?: string, limit = 50) {
  const filter = q ? { nameNormalized: { $regex: escapeRegex(normalizeName(q)) } } : {};
  return Customer.find(filter).sort({ name: 1 }).limit(limit).lean();
}

export async function getCustomer(id: string) {
  if (!isValidObjectId(id)) return null;
  return Customer.findById(id).lean();
}

export async function updateCustomer(id: string, patch: { name?: string; phone?: string; notes?: string; promiseDate?: string | null; address?: string; family?: string[]; addFamily?: string }) {
  if (!isValidObjectId(id)) throw Errors.notFound('Customer');
  const c = await Customer.findById(id);
  if (!c) throw Errors.notFound('Customer');
  const { addFamily, promiseDate, ...rest } = patch;
  Object.assign(c, rest);
  if (promiseDate !== undefined) c.promiseDate = promiseDate ?? undefined;
  if (addFamily && !c.family.some((n) => normalizeName(n) === normalizeName(addFamily))) c.family.push(addFamily);
  if (c.family.length > 12) throw Errors.badRequest('At most 12 family members');
  await c.save();
  // The phone number is how a customer sees their records, so a new number must be put on the old records too.
  if (patch.phone) for (const m of ['Invoice', 'Payment', 'Reminder', 'Message', 'VoiceClip', 'Cancellation']) await model(m).updateMany({ customerId: c._id }, { customerPhone: patch.phone });
  return c.toObject();
}

/** Customers whose name sounds the same in another script or spelling. Only for asking "which one?". */
export async function findBySound(name: string) {
  const sound = nameSound(name);
  if (sound.length < 2) return [];
  return (await Customer.find({}).limit(500).lean()).filter((c) => nameSound(c.name) === sound).slice(0, 5);
}

/** Used by the voice resolver: exact normalised match first, then prefix match. */
export async function findByName(name: string) {
  const n = normalizeName(name);
  const exact = await Customer.find({ nameNormalized: n }).limit(5).lean();
  if (exact.length) return exact;
  return Customer.find({ nameNormalized: { $regex: `^${escapeRegex(n)}` } }).limit(5).lean();
}
