// "Say it instead of typing it": turns a recording into the text of one field (shop name, search, chat message).
import { AppError } from '../../platform/errors';
import type { Language } from '../businesses/business.model';
import { aiClient } from './aiClient';
import { checkWav, inOwnersScript } from './audio';

export async function speechToText(wav: Buffer, language: Language): Promise<string> {
  checkWav(wav);
  const heard = await aiClient().transcribe(wav, language);
  const text = heard.transcript.trim().replace(/[.۔]+$/, '');
  if (!heard.clear || !inOwnersScript(text, language)) throw new AppError(422, 'NOT_CLEAR', 'I could not hear that clearly. Please say it again.');
  return text;
}
