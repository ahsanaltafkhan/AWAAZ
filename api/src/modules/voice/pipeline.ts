// The voice pipeline consumers.
//
//   voice.command.received --(group awaaz-pipeline)--> AI stages, strict validation, resolution
//   command.confirmed      --(group awaaz-executor)--> execute the confirmed actions with the business services
//
// Both handlers are idempotent: they only act on a command in the status they expect, so a message
// delivered twice does nothing the second time. Status changes are emitted for live updates.
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { config } from '../../config';
import { logger } from '../../platform/logger';
import { AppError } from '../../platform/errors';
import { TOPICS, consume, publish } from '../../platform/bus';
import { validateIntent, type ValidatedAction } from './catalogue';
import { resolve } from './resolver';
import { answerQueries, attachBill, executeBill, executeChanges } from './executor';
import { aiClient, type PendingQuestion } from './aiClient';
import { inOwnersScript } from './audio';
import { PendingAction, VoiceCommand } from './voice.model';
import { findOpenBill } from '../bills/bill.module';
import { Customer } from '../customers/customer.model';

/** Live status updates; events/consumers.ts forwards them to the owner's Socket.IO room. */
export const voiceEvents = new EventEmitter();

export function toView(cmd: any, detail = false) {
  let status = cmd.status;
  if (status === 'awaiting_confirmation' && cmd.expiresAt && cmd.expiresAt.getTime() <= Date.now()) {
    status = 'expired';
    VoiceCommand.updateOne({ _id: cmd._id, status: 'awaiting_confirmation' }, { status: 'expired' }).catch(() => undefined);
    PendingAction.updateOne({ commandId: cmd._id, status: 'pending' }, { status: 'expired' }).catch(() => undefined);
  }
  return {
    id: String(cmd._id), status, language: cmd.language, input: cmd.input, replyTo: cmd.replyTo ? String(cmd.replyTo) : null,
    transcript: cmd.transcript ?? null, english: cmd.english ?? null, audioSeconds: cmd.audioSeconds ?? null,
    actions: cmd.actions ?? null, notes: cmd.notes ?? [], clarification: cmd.clarification ?? null, choice: cmd.choice ?? null,
    answer: cmd.answer ?? null, results: cmd.results ?? null, message: cmd.message ?? null,
    expiresAt: cmd.expiresAt ?? null, createdAt: cmd.createdAt, updatedAt: cmd.updatedAt, completedAt: cmd.completedAt ?? null,
    timingsMs: cmd.timingsMs ?? null, models: cmd.models ?? null,
    ...(detail && { intent: cmd.intentRaw ?? null }),
  };
}

const emit = (cmd: any) => voiceEvents.emit('update', { tenantId: String(cmd.tenantId), userId: String(cmd.userId), command: toView(cmd) });

async function save(cmd: any, patch: Record<string, unknown>) {
  Object.assign(cmd, patch);
  for (const k of Object.keys(patch)) cmd.markModified(k);
  await cmd.save();
  emit(cmd);
}

export async function deleteAudio(cmd: any) {
  if (!cmd.audioPath) return;
  await fs.rm(cmd.audioPath, { force: true }).catch((err) => logger.warn({ err: err.message }, 'audio delete failed'));
  cmd.audioPath = undefined;
  cmd.audioDeletedAt = new Date();
}

/** Removes the finished bill actions, and moves the owner's choices and the shown actions to their new places. */
function dropBillActions(cmd: any, shown: { kind: string; index: number }[]) {
  const real = (cmd.intentActions as ValidatedAction[]).filter((a) => a.kind !== 'none');
  const kept = real.map((a, i) => (a.kind === 'bill' ? -1 : i)).filter((i) => i >= 0);
  cmd.intentActions = kept.map((i) => real[i]);
  cmd.overrides = Object.fromEntries(Object.entries(cmd.overrides ?? {}).flatMap(([k, v]) => {
    const [i, ...path] = k.split(':'), at = kept.indexOf(Number(i));
    return at < 0 ? [] : [[`${at}:${path.join(':')}`, v]];
  }));
  for (const a of shown) a.index = kept.indexOf(a.index);
  cmd.markModified('intentActions');
  cmd.markModified('overrides');
}

/** Decide what happens next for an interpreted command (also re-run after the owner picks a choice). */
export async function decide(cmd: any) {
  const res = await resolve(cmd.intentActions as ValidatedAction[], cmd.overrides ?? {}, cmd.chatCustomerId ? String(cmd.chatCustomerId) : undefined);
  if (res.state === 'reject') return save(cmd, { status: 'rejected', message: res.message, clarification: null, choice: null });
  if (res.state === 'clarify') return save(cmd, { status: 'needs_clarification', clarification: res.clarification, choice: null });
  if (res.state === 'choose') return save(cmd, { status: 'needs_choice', choice: res.choice, clarification: null });

  const bill = res.actions.filter((a) => a.kind === 'bill');
  const notes = [...res.notes];
  try {
    if (bill.length) {
      await executeBill(bill);
      dropBillActions(cmd, res.actions);   // done: never again for this command
    }
    notes.push(...await attachBill(res.actions));
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    return save(cmd, { status: 'rejected', message: { code: err.code, text: err.message, vars: err.details }, clarification: null, choice: null });
  }

  const queries = res.actions.filter((a) => a.kind === 'query');
  const changes = res.actions.filter((a) => a.kind === 'change');
  const answer = queries.length ? await answerQueries(queries) : null;
  if (!changes.length) return save(cmd, { status: queries.length ? 'answered' : 'executed', answer, actions: res.actions, notes, clarification: null, choice: null, completedAt: new Date() });

  const expiresAt = new Date(Date.now() + config.PENDING_ACTION_TTL_SEC * 1000);
  await PendingAction.findOneAndUpdate(
    { commandId: cmd._id },
    { $set: { actions: changes, status: 'pending', expiresAt } },
    { upsert: true, new: true },
  );
  return save(cmd, { status: 'awaiting_confirmation', actions: res.actions, answer, notes, expiresAt, clarification: null, choice: null });
}

// Actions that act on one customer. When the owner has a customer's chat open and did not say a name,
// that customer is used. Other questions and reports are never touched.
const NEEDS_CUSTOMER = new Set(['invoice.create', 'invoice.discount', 'payment.record', 'reminder.send', 'message.send', 'customer.update', 'bill.khata', 'khata.opening', 'claim.accept', 'claim.refuse', 'customer.account',
  'order.accept', 'order.refuse', 'order.finished', 'order.change', 'order.ready', 'order.onway', 'order.delivered']);
async function fillChatCustomer(actions: ValidatedAction[], chatCustomerId: unknown) {
  if (!chatCustomerId) return;
  const customer = await Customer.findById(chatCustomerId).lean();
  if (!customer) return;
  for (const a of actions) {
    const needsName = NEEDS_CUSTOMER.has(a.type) && a.missing.includes('customerName');
    const lastBill = ['invoice.get', 'invoice.cancel', 'payment.cancel'].includes(a.type) && !a.params.customerName && !a.params.invoiceNumber;
    if (needsName || lastBill) {
      a.params.customerName = customer.name;
      a.missing = a.missing.filter((m) => m !== 'customerName');
    }
  }
}

async function onReceived(msg: { payload: { commandId: string } }) {
  const cmd: any = await VoiceCommand.findById(msg.payload.commandId);
  if (!cmd || cmd.status !== 'received') return;   // already handled (duplicate delivery)
  await save(cmd, { status: 'processing' });

  let parent: any = null;
  let context: PendingQuestion | undefined;
  if (cmd.replyTo) {
    parent = await VoiceCommand.findById(cmd.replyTo);
    if (parent?.status === 'needs_clarification') {
      const c = parent.clarification;
      const missing = [...(c.invalid ?? []), ...(c.missing ?? [])];
      context = { actions: (parent.intentActions as ValidatedAction[]).filter((a) => a.kind !== 'none').map((a) => ({ type: a.type, params: a.params })), missing, question: c.question.text };
    }
  }

  // Stage 1: speech to text. Typed text (mock mode, tests) skips it.
  const models: Record<string, string> = {}, timingsMs: Record<string, number> = {};
  const stage = async <T extends { model: string }>(name: string, run: () => Promise<T>) => {
    const t0 = Date.now();
    const r = await run();
    models[name] = r.model;
    timingsMs[name] = Date.now() - t0;
    return r;
  };
  let transcript: string = cmd.textInput ?? '';
  let english: string, intent: unknown;
  try {
    if (cmd.audioPath) {
      const wav = await fs.readFile(cmd.audioPath);
      const heard = await stage('transcribe', () => aiClient().transcribe(wav, cmd.language));
      transcript = heard.transcript.trim();
      if (!heard.clear || !inOwnersScript(transcript, cmd.language)) {
        return save(cmd, { transcript, models, timingsMs, status: 'needs_repeat', message: { code: 'NOT_CLEAR', text: 'I could not hear that clearly. Please say it again.' } });
      }
      await save(cmd, { transcript });   // the owner sees their own words while the rest is running
    }
    // Stage 2: translation to English. Stage 3: English + original words -> actions.
    english = (await stage('translate', () => aiClient().translate(transcript, cmd.language))).english;
    intent = (await stage('understand', () => aiClient().understand({ transcript, english, pending: context }))).intent;
  } catch (err) {
    const e = err instanceof AppError ? err : new AppError(502, 'AI_ERROR', 'The voice service failed');
    if (e !== err) logger.error({ err: (err as Error).message }, 'AI stage failed');
    return save(cmd, { transcript, models, timingsMs, status: 'failed', message: { code: e.code, text: e.message } });
  } finally {
    if (cmd.audioPath) { await deleteAudio(cmd); await cmd.save(); }   // retention: raw audio is deleted as soon as it has been used
  }

  // Stage 4: validation. The AI's answer is untrusted data until it passes the catalogue check.
  const base = { transcript, english, intentRaw: intent ?? null, models, timingsMs };
  const v = validateIntent(intent);
  if (!v.ok) {
    logger.warn({ reason: v.reason }, 'AI output rejected by schema validation');
    return save(cmd, { ...base, status: 'rejected', message: { code: 'INVALID_INTENT', text: 'I did not understand that command. Please say it differently.', vars: { reason: v.reason } } });
  }
  if (parent && context) await save(parent, { status: 'superseded' });
  // "Write it in the khata": the customer already chosen on the bill, or the one whose account is open.
  await fillChatCustomer(v.actions, cmd.chatCustomerId ?? (v.actions.some((a) => a.type === 'bill.khata') ? (await findOpenBill())?.customerId : undefined));
  Object.assign(cmd, base, { intentActions: v.actions });
  cmd.markModified('intentActions');
  await decide(cmd);
  await publish(TOPICS.interpreted, 'command.interpreted', { commandId: String(cmd._id), status: cmd.status });
}

async function onConfirmed(msg: { payload: { commandId: string } }) {
  const cmd: any = await VoiceCommand.findById(msg.payload.commandId);
  if (!cmd || cmd.status !== 'executing') return;   // idempotent
  const pending = await PendingAction.findOne({ commandId: cmd._id, status: 'confirmed' }).lean();
  if (!pending) return save(cmd, { status: 'failed', message: { code: 'NOTHING_TO_EXECUTE', text: 'Nothing to execute.' } });
  const results = await executeChanges(pending.actions as any, String(cmd._id));
  const ok = results.filter((r) => r.ok).length;
  const status = ok === results.length ? 'executed' : ok ? 'partly_executed' : 'failed';
  await save(cmd, { status, results, completedAt: new Date(), ...(status !== 'executed' && { message: { code: 'SOME_ACTIONS_FAILED', text: `${results.length - ok} of ${results.length} actions could not be completed.` } }) });
}

let registered = false;
export function registerVoiceConsumers() {
  if (registered) return;
  registered = true;
  consume(TOPICS.voiceReceived, 'awaaz-pipeline', onReceived);
  consume(TOPICS.confirmed, 'awaaz-executor', onConfirmed);
}

/** Retention backstop: delete any audio file older than 10 minutes (e.g. after a crash). */
export async function sweepAudio(maxAgeMs = 10 * 60 * 1000) {
  const { readdir, stat, rm } = fs;
  let removed = 0;
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) await walk(p);
      else if (Date.now() - (await stat(p)).mtimeMs > maxAgeMs) { await rm(p, { force: true }); removed++; }
    }
  };
  await walk(config.AUDIO_DIR);
  return removed;
}
