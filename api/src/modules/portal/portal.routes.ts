// Customer portal (role "customer"). A customer can belong to several businesses, so these queries
// run in the tenant plugin's customer scope: the plugin forces { customerPhone: <verified phone> }
// from the JWT. Nothing the client sends can widen that filter.
import { Router } from 'express';
import { z } from 'zod';
import { isValidObjectId } from 'mongoose';
import { parse } from '../../platform/validate';
import fs from 'node:fs/promises';
import { AppError, Errors } from '../../platform/errors';
import { getContext } from '../../platform/context';
import { hitCounter } from '../../platform/redis';
import { LANGUAGES } from '../businesses/business.model';
import { aiClient } from '../voice/aiClient';
import { checkWav, inOwnersScript } from '../voice/audio';
import { portalAudioUpload } from '../voice/voice.routes';
import { Invoice } from '../invoices/invoice.model';
import { Payment } from '../payments/payment.module';
import { Reminder } from '../reminders/reminder.module';
import { portalChatRouter } from '../chat/chat.module';

const customer = { scope: 'customer' as const };
const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });

export const portalRouter = Router();
portalRouter.use('/chats', portalChatRouter);

portalRouter.get('/invoices', async (req, res) => {
  const { limit } = parse(listQuery, req.query);
  const rows = await Invoice.find({}, {
    invoiceNumber: 1, businessName: 1, items: 1, subtotal: 1, discount: 1, total: 1, paid: 1, balance: 1, status: 1, date: 1,
  }).setOptions(customer).sort({ date: -1 }).limit(limit).lean();
  res.json({ invoices: rows });
});

portalRouter.get('/invoices/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw Errors.notFound('Invoice');
  const inv = await Invoice.findOne({ _id: req.params.id }).setOptions(customer).lean();
  if (!inv) throw Errors.notFound('Invoice');   // another customer's invoice looks exactly like a missing one
  const { tenantId: _t, customerId: _c, voiceCommandId: _v, ...view } = inv as Record<string, unknown>;
  res.json(view);
});

portalRouter.get('/payments', async (req, res) => {
  const { limit } = parse(listQuery, req.query);
  const rows = await Payment.find({}, { businessName: 1, amount: 1, method: 1, allocations: 1, receivedAt: 1 })
    .setOptions(customer).sort({ receivedAt: -1 }).limit(limit).lean();
  res.json({ payments: rows });
});

portalRouter.get('/reminders', async (req, res) => {
  const { limit } = parse(listQuery, req.query);
  const rows = await Reminder.find({}, { businessName: 1, invoiceNumber: 1, amountDue: 1, message: 1, createdAt: 1 })
    .setOptions(customer).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ reminders: rows });
});

// A customer SPEAKS a chat message. Only speech-to-text runs: a customer can never create an action.
// The text goes into the message box, and the customer checks it and presses send. The file is always deleted.
const SPEECH_LIMIT = 10, SPEECH_WINDOW_SEC = 10 * 60;
portalRouter.post('/speech', portalAudioUpload, async (req, res) => {
  const file = req.file;
  if (!file) throw Errors.badRequest('Audio is required');
  // The recording is read into memory and deleted before anything else, so no file is left behind
  // whatever happens next (and the file is gone before the response is sent).
  const wav = await fs.readFile(file.path).finally(() => fs.rm(file.path, { force: true }));
  const n = await hitCounter(`speech:rl:${getContext()!.userId}`, SPEECH_WINDOW_SEC);
  if (n > SPEECH_LIMIT) throw new AppError(429, 'TOO_MANY_RECORDINGS', 'Too many recordings. Please wait a few minutes and try again.');
  const { language } = parse(z.object({ language: z.enum(LANGUAGES) }), req.body);
  checkWav(wav);
  const heard = await aiClient().transcribe(wav, language);
  const transcript = heard.transcript.trim().replace(/[.۔]+$/, '');
  if (!heard.clear || !inOwnersScript(transcript)) throw new AppError(422, 'NOT_CLEAR', 'I could not hear that clearly. Please say it again.');
  res.json({ transcript });
});

