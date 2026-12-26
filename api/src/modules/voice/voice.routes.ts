// Voice command API (owner only).
//   POST /voice/commands                 audio upload (multipart "audio") or typed {text} for mock mode and tests; 202
//   POST /voice/actions                  the same change asked with a button: no AI, but the same checks and confirmation
//   GET  /voice/commands                 command history
//   GET  /voice/commands/:id             one command (with the raw AI output, for transparency)
//   POST /voice/commands/:id/confirm     the ONLY way a business change is executed
//   POST /voice/commands/:id/cancel
//   POST /voice/commands/:id/answer      a spoken yes or no, or one part of the confirmation said again
//   POST /voice/speak                    a sentence of the screen read aloud (WAV)
//   POST /voice/commands/:id/choose      pick a customer/product for an ambiguous name
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { isValidObjectId, Types } from 'mongoose';
import { z } from 'zod';
import { config } from '../../config';
import { getContext, runWithContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { parse } from '../../platform/validate';
import { TOPICS, publish } from '../../platform/bus';
import { logger } from '../../platform/logger';
import { Business, LANGUAGES } from '../businesses/business.model';
import { OPEN_STATUSES, PendingAction, VoiceCommand } from './voice.model';
import { checkWav } from './audio';
import { speechToText } from './speech';
import { CATALOGUE, isChange, validateIntent, type ActionType } from './catalogue';
import { decide, deleteAudio, toView } from './pipeline';
import { sayAgain } from './sayAgain';
import { speak } from './speak';
import { yesOrNo } from './yesNo';
import { Customer } from '../customers/customer.model';
import { Product } from '../products/product.model';

const AUDIO_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/wave']);   // the browser converts to WAV before uploading

const upload = multer({
  storage: multer.diskStorage({
    // The tenant is captured in audioUpload before the stream starts: busboy runs these callbacks
    // in stream events, where the AsyncLocalStorage request context can be lost. Never throw here,
    // a throw inside a stream callback crashes the whole process.
    destination: (req, _file, cb) => {
      const tenantId = (req as UploadRequest).uploadTenantId;
      if (!tenantId) return cb(new AppError(401, 'TENANT_REQUIRED', 'No business context for upload'), '');
      const dir = path.join(config.AUDIO_DIR, tenantId);
      fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
    },
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.audio`),   // never the client's file name
  }),
  limits: { fileSize: config.AUDIO_MAX_BYTES, files: 1, fields: 5, fieldSize: 1000 },
  fileFilter: (_req, file, cb) => {
    const type = file.mimetype.split(';')[0].trim().toLowerCase();
    if (AUDIO_TYPES.has(type)) cb(null, true);
    else cb(new AppError(415, 'AUDIO_TYPE_NOT_ALLOWED', 'Upload an audio recording'));
  },
});
type UploadRequest = Request & { uploadTenantId?: string };
export function audioUpload(req: Request, res: Response, next: NextFunction) {
  const ctx = getContext();
  if (!ctx?.tenantId) return next(new AppError(401, 'TENANT_REQUIRED', 'No business context for upload'));
  runUpload(req, res, next, ctx, ctx.tenantId);
}

/** Customers have no shop id, so their recordings go to a folder named after their user id from the token. */
export function portalAudioUpload(req: Request, res: Response, next: NextFunction) {
  const ctx = getContext();
  if (!ctx?.userId) return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  runUpload(req, res, next, ctx, `customers/${ctx.userId}`);
}

function runUpload(req: Request, res: Response, next: NextFunction, ctx: NonNullable<ReturnType<typeof getContext>>, folder: string) {
  (req as UploadRequest).uploadTenantId = folder;
  // Re-enter the request context for everything after the upload (route handler, tenant-scoped queries).
  upload.single('audio')(req, res, (err: unknown) => runWithContext(ctx, () => {
    if (err instanceof multer.MulterError) {
      return next(err.code === 'LIMIT_FILE_SIZE'
        ? new AppError(413, 'AUDIO_TOO_LARGE', `Recording is larger than ${Math.round(config.AUDIO_MAX_BYTES / 1024 / 1024)} MB`)
        : new AppError(400, 'BAD_UPLOAD', 'Invalid upload'));
    }
    next(err);
  }));
}

const createSchema = z.object({
  text: z.string().trim().min(1).max(500).optional(),
  replyTo: z.string().refine(isValidObjectId, 'Invalid id').optional(),
  customerId: z.string().refine(isValidObjectId, 'Invalid id').optional(),   // the customer whose chat is open
  language: z.enum(LANGUAGES).optional(),
}).strict();

export const voiceRouter = Router();

async function replaceUnfinished(userId: string, except?: string) {
  const open = await VoiceCommand.find({ userId, status: { $in: OPEN_STATUSES.filter((s) => s !== 'received' && s !== 'processing') }, ...(except && { _id: { $ne: new Types.ObjectId(except) } }) }, { _id: 1 }).lean();
  if (!open.length) return;
  const ids = open.map((o) => o._id);
  await VoiceCommand.updateMany({ _id: { $in: ids } }, { status: 'superseded' });
  await PendingAction.updateMany({ commandId: { $in: ids }, status: 'pending' }, { status: 'cancelled' });
}

const actionSchema = z.object({
  type: z.string().refine((t): t is ActionType => Object.hasOwn(CATALOGUE, t) && isChange(t as ActionType), 'Not a change'),
  params: z.record(z.string(), z.unknown()).default({}),
  customerId: z.string().refine(isValidObjectId, 'Invalid id').optional(),   // buttons know the record, so nothing is looked up by name
  productId: z.string().refine(isValidObjectId, 'Invalid id').optional(),
  entryId: z.string().refine(isValidObjectId, 'Invalid id').optional(),     // the bill, payment or request that was pressed
}).strict();
voiceRouter.post('/actions', async (req, res) => {
  const body = parse(actionSchema, req.body);
  const ctx = getContext()!;
  const [customer, product] = await Promise.all([body.customerId ? Customer.findById(body.customerId).lean() : null, body.productId ? Product.findById(body.productId).lean() : null]);
  if (body.customerId && !customer) throw Errors.notFound('Customer');
  if (body.productId && !product) throw Errors.notFound('Product');
  const checked = validateIntent({ actions: [{ type: body.type, params: { ...body.params, ...(customer && { customerName: customer.name }), ...(product && { productName: product.name }) } }] });
  if (!checked.ok) throw Errors.badRequest(checked.reason);
  const [action] = checked.actions;
  if (action.invalid.length || action.missing.length) throw Errors.badRequest(`Check ${[...action.invalid, ...action.missing].join(', ')}`);
  await replaceUnfinished(ctx.userId!);
  const business = await Business.findById(ctx.tenantId).lean();
  const cmd = await VoiceCommand.create({
    userId: ctx.userId, language: business?.language ?? 'ur', status: 'processing', input: 'button', intentActions: checked.actions,
    overrides: { ...(customer && { '0:customerName': String(customer._id) }), ...(product && { '0:productName': String(product._id) }), ...(body.entryId && { '0:entry': body.entryId }) },
  });
  await decide(cmd);
  res.status(201).json(toView(cmd));
});

voiceRouter.post('/commands', audioUpload, async (req, res) => {
  const file = req.file;
  try {
    const body = parse(createSchema, req.body ?? {});
    const ctx = getContext()!;
    if (!file && !body.text) throw Errors.badRequest('Send an audio recording');
    if (!file && !config.voiceTextInput) throw new AppError(403, 'TEXT_INPUT_DISABLED', 'Text input is disabled; send audio');
    const audioSeconds = file ? checkWav(await fs.promises.readFile(file.path)) : undefined;
    const business = await Business.findById(ctx.tenantId).lean();
    const language = body.language ?? business?.language;
    if (!language) throw new AppError(409, 'LANGUAGE_NOT_SET', 'Choose a language first');

    // The customer whose chat is open. Checked against this shop (the tenant plugin scopes the query).
    if (body.customerId && !(await Customer.exists({ _id: body.customerId }))) throw Errors.notFound('Customer');
    let chatCustomerId: string | undefined = body.customerId;
    if (body.replyTo) {
      const parent = await VoiceCommand.findById(body.replyTo).lean();
      if (!parent) throw Errors.notFound('Command');
      if (parent.status !== 'needs_clarification') throw new AppError(409, 'NOT_WAITING_FOR_ANSWER', 'That command is not waiting for an answer');
      chatCustomerId ??= parent.chatCustomerId ? String(parent.chatCustomerId) : undefined;   // an answer keeps the question's customer
    }
    // A new command replaces any unfinished one (this is how "no, I meant ..." corrections work).
    await replaceUnfinished(ctx.userId!, body.replyTo);

    const cmd = await VoiceCommand.create({
      userId: ctx.userId, language, status: 'received', replyTo: body.replyTo, chatCustomerId,
      input: file ? 'audio' : 'text', textInput: file ? undefined : body.text, audioPath: file?.path, audioSeconds,
    });
    try {
      await publish(TOPICS.voiceReceived, 'voice.command.received', { commandId: String(cmd._id), language, input: cmd.input });
    } catch (err) {
      // Kafka unavailable: voice fails with a clear message; the rest of the API keeps working.
      logger.warn({ err: (err as Error).message }, 'voice.command.received not published');
      await deleteAudio(cmd);
      cmd.status = 'failed';
      cmd.message = { code: 'VOICE_UNAVAILABLE', text: 'Voice commands are not available right now. Please try again shortly.' };
      await cmd.save();
      throw new AppError(503, 'VOICE_UNAVAILABLE', 'Voice commands are not available right now');
    }
    res.status(202).json(toView(cmd));
  } catch (err) {
    if (file) fs.rm(file.path, { force: true }, () => undefined);
    throw err;
  }
});

// Speech-to-text only, for the search boxes and text fields of the owner. The words are shown, nothing is done with them.
voiceRouter.post('/speech', audioUpload, async (req, res) => {
  if (!req.file) throw Errors.badRequest('Audio is required');
  const wav = await fs.promises.readFile(req.file.path).finally(() => fs.promises.rm(req.file!.path, { force: true }));
  const business = await Business.findById(getContext()!.tenantId).lean();
  res.json({ transcript: await speechToText(wav, business?.language ?? 'ur') });
});

voiceRouter.post('/speak', async (req, res) => {
  const { text } = parse(z.object({ text: z.string().trim().min(1).max(600) }).strict(), req.body);
  const wav = await speak(text);
  res.type('audio/wav').send(wav);
});

voiceRouter.get('/commands', async (req, res) => {
  const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }), req.query);
  const items = await VoiceCommand.find({}).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ items: items.map((c) => toView(c)) });
});

async function load(id: string) {
  const cmd = isValidObjectId(id) ? await VoiceCommand.findById(id) : null;
  if (!cmd) throw Errors.notFound('Command');
  return cmd as any;
}

voiceRouter.get('/commands/:id', async (req, res) => { res.json(toView(await load(req.params.id), true)); });

/** The ONLY way a business change is executed: by the button or by a spoken yes. */
async function confirm(cmd: any) {
  // One atomic step: only a pending, unexpired action can be confirmed, and only once.
  const pending = await PendingAction.findOneAndUpdate(
    { commandId: cmd._id, status: 'pending', expiresAt: { $gt: new Date() } },
    { $set: { status: 'confirmed' } },
    { new: true },
  );
  if (!pending) {
    const existing = await PendingAction.findOne({ commandId: cmd._id }).lean();
    if (existing?.status === 'pending' || existing?.status === 'expired' || toView(cmd).status === 'expired') {
      await PendingAction.updateOne({ commandId: cmd._id, status: 'pending' }, { status: 'expired' });
      if (cmd.status === 'awaiting_confirmation') { cmd.status = 'expired'; await cmd.save(); }
      throw new AppError(410, 'CONFIRMATION_EXPIRED', 'This command has expired. Please say it again.');
    }
    throw new AppError(409, 'NOT_AWAITING_CONFIRMATION', 'This command is not waiting for confirmation');
  }
  cmd.status = 'executing';
  cmd.confirmedAt = new Date();
  await cmd.save();
  try {
    await publish(TOPICS.confirmed, 'command.confirmed', { commandId: String(cmd._id) });
  } catch {
    // Broker down: undo the confirmation so the owner can try again; nothing was executed.
    await PendingAction.updateOne({ _id: pending._id }, { status: 'pending' });
    cmd.status = 'awaiting_confirmation';
    await cmd.save();
    throw new AppError(503, 'VOICE_UNAVAILABLE', 'Could not confirm right now. Please try again.');
  }
  return cmd;
}
voiceRouter.post('/commands/:id/confirm', async (req, res) => { res.status(202).json(toView(await confirm(await load(req.params.id)))); });

async function cancel(cmd: any) {
  if (!OPEN_STATUSES.includes(cmd.status)) throw new AppError(409, 'NOT_CANCELLABLE', 'This command can no longer be cancelled');
  await PendingAction.updateOne({ commandId: cmd._id, status: 'pending' }, { status: 'cancelled' });
  cmd.status = 'cancelled';
  await cmd.save();
  return cmd;
}
voiceRouter.post('/commands/:id/cancel', async (req, res) => { res.json(toView(await cancel(await load(req.params.id)))); });

// The spoken answer to a confirmation: "yes" or "no", or, with `part`, one row said again.
const PART = /^\d:(items\[\d{1,2}\]|bill\[\d{1,2}\]|[a-zA-Z]{2,20})$/;
const answerSchema = z.object({ text: z.string().trim().min(1).max(200).optional(), part: z.string().regex(PART).optional() }).strict();
voiceRouter.post('/commands/:id/answer', audioUpload, async (req, res) => {
  const audio = req.file ? await fs.promises.readFile(req.file.path).finally(() => fs.promises.rm(req.file!.path, { force: true })) : null;
  const body = parse(answerSchema, req.body ?? {});
  const cmd = await load(String(req.params.id));
  if (toView(cmd).status !== 'awaiting_confirmation') throw new AppError(409, 'NOT_AWAITING_CONFIRMATION', 'This command is not waiting for confirmation');
  if (!audio && !body.text) throw Errors.badRequest('Send an audio recording');
  if (!audio && !config.voiceTextInput) throw new AppError(403, 'TEXT_INPUT_DISABLED', 'Text input is disabled; send audio');
  const said = audio ? await speechToText(audio, cmd.language) : body.text!;
  if (body.part) return void res.json(toView(await sayAgain(cmd, body.part, said)));
  const answer = yesOrNo(said);
  if (answer === 'unclear') throw new AppError(422, 'SAY_YES_OR_NO', 'Please say yes or no');
  res.json(toView(await (answer === 'yes' ? confirm(cmd) : cancel(cmd))));
});

voiceRouter.post('/commands/:id/choose', async (req, res) => {
  const { optionId } = parse(z.object({ optionId: z.string().min(1).max(40) }).strict(), req.body);
  const cmd = await load(req.params.id);
  if (optionId === 'skip') {
    // "No number": only for a missing phone number of a new customer, never for other questions.
    if (cmd.status !== 'needs_clarification' || cmd.clarification?.missing?.[0] !== 'phone') throw new AppError(409, 'SKIP_NOT_ALLOWED', 'Only the phone number can be skipped');
    cmd.overrides = { ...(cmd.overrides ?? {}), [`${cmd.clarification.actionIndex}:phone`]: 'skip' };
    cmd.markModified('overrides');
    await decide(cmd);
    return res.json(toView(cmd));
  }
  if (cmd.status !== 'needs_choice' || !cmd.choice) throw new AppError(409, 'NOT_WAITING_FOR_CHOICE', 'This command is not waiting for a choice');
  const { choice } = cmd;
  const valid = optionId === 'new' ? choice.allowNew : choice.options.some((o: { id: string }) => o.id === optionId);
  if (!valid) throw Errors.badRequest('Not one of the offered options');
  cmd.overrides = { ...(cmd.overrides ?? {}), [`${choice.actionIndex}:${choice.path}`]: optionId };
  cmd.markModified('overrides');
  await decide(cmd);
  res.json(toView(cmd));
});
