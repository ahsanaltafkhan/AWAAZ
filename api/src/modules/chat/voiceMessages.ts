// Voice messages: a recording that the other side can play. (This is different from a voice COMMAND, whose
// recording is deleted.) The audio is a tenant record like any other, so the same rules decide who may hear it.
import fs from 'node:fs/promises';
import { Router } from 'express';
import { Schema, isValidObjectId, model, type Types } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { getContext, runWithTenant } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { hitCounter } from '../../platform/redis';
import { checkWav } from '../voice/audio';
import { audioUpload, portalAudioUpload } from '../voice/voice.routes';
import { asCustomer, sendMessage, shopChat } from './chat.module';

const clipSchema = new Schema({ messageId: { type: Schema.Types.ObjectId, required: true }, customerId: { type: Schema.Types.ObjectId, required: true }, customerPhone: String, audio: { type: Buffer, required: true } }, { timestamps: true });
clipSchema.plugin(tenantPlugin);
clipSchema.index({ messageId: 1 }, { unique: true });
export const VoiceClip = model('VoiceClip', clipSchema);

/** Reads the upload into memory and deletes the file, then checks that it is a real recording. */
async function recording(file?: Express.Multer.File) {
  if (!file) throw Errors.badRequest('Send an audio recording');
  const wav = await fs.readFile(file.path).finally(() => fs.rm(file.path, { force: true }));
  const seconds = Math.max(1, Math.round(checkWav(wav)));
  if (await hitCounter(`voicemsg:rl:${getContext()!.userId}`, 600) > 30) throw new AppError(429, 'TOO_MANY_RECORDINGS', 'Too many recordings. Please wait a few minutes.');
  return { wav, seconds };
}
const save = (customerId: string, from: 'owner' | 'customer', { wav, seconds }: { wav: Buffer; seconds: number }) =>
  sendMessage({ customerId, from, seconds, before: async (m: { _id: Types.ObjectId; customerId: unknown; customerPhone?: string | null }) => { await VoiceClip.create({ messageId: m._id, customerId: m.customerId, customerPhone: m.customerPhone, audio: wav }); } });

async function play(id: string, options: object) {
  const clip = isValidObjectId(id) ? await VoiceClip.findOne({ messageId: id }).setOptions(options).lean() : null;
  if (!clip) throw Errors.notFound('Recording');
  return Buffer.from((clip.audio as unknown as { buffer: Uint8Array }).buffer);
}

export const voiceMessageRouter = Router();
voiceMessageRouter.post('/:id/voice', audioUpload, async (req, res) => { res.status(201).json(await save(String(req.params.id), 'owner', await recording(req.file))); });
voiceMessageRouter.get('/voice/:id', async (req, res) => { const wav = await play(req.params.id, {}); res.type('audio/wav').send(wav); });

export const portalVoiceMessageRouter = Router();
portalVoiceMessageRouter.post('/:id/voice', portalAudioUpload, async (req, res) => {
  const clip = await recording(req.file);
  const chat = await shopChat(String(req.params.id));
  res.status(201).json(await runWithTenant(chat.shopId, getContext()!.requestId, () => save(chat.customerId, 'customer', clip)));
});
portalVoiceMessageRouter.get('/voice/:id', async (req, res) => { const wav = await play(req.params.id, asCustomer); res.type('audio/wav').send(wav); });
