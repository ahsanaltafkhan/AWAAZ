// "I paid": the customer's request. It changes no balance. The owner accepts it (then it becomes a payment)
// or refuses it. A request is a chat message with a state, so both sides see it in the conversation.
import { isValidObjectId, type ClientSession } from 'mongoose';
import { AppError } from '../../platform/errors';
import { Message } from './chat.module';

const done = () => new AppError(409, 'CLAIM_DONE', 'This request was already answered');

/** Called by every payment, in its transaction: the request it answers cannot be accepted a second time. */
export async function closeClaim(session: ClientSession, p: { customerId: string; amount: number; claimId?: string }) {
  if (p.claimId) {
    const r = await Message.updateOne({ _id: p.claimId, customerId: p.customerId, type: 'claim.paid', state: 'open', amount: p.amount }, { state: 'accepted' }, { session });
    if (!r.modifiedCount) throw done();
  } else await Message.updateOne({ customerId: p.customerId, type: 'claim.paid', state: 'open', amount: p.amount }, { state: 'accepted' }, { session });   // the same money, written without the request
}
export async function refuseClaim(claimId: string) {
  const m = await Message.findOneAndUpdate({ _id: claimId, type: 'claim.paid', state: 'open' }, { state: 'refused' }, { new: true }).lean();
  if (!m) throw done();
  return m;
}
/** The request with this id, or the newest open one of the customer. */
export const openClaim = (customerId: string | undefined, claimId?: string) =>
  Message.findOne({ type: 'claim.paid', state: 'open', ...(claimId ? { _id: isValidObjectId(claimId) ? claimId : null } : { customerId }) }).sort({ createdAt: -1 }).lean();
