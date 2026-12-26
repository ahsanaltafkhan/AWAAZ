// speak(text): reads a sentence aloud with Google's Gemini speech model and returns a WAV.
// The model hears the language from the text. The audio of a sentence is kept on disk, so a repeated
// sentence ("Which customer?") is asked from Google only once. If this fails the screens work without sound.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { config } from '../../config';
import { AppError } from '../../platform/errors';
import { logger } from '../../platform/logger';
import { countAiRequest } from './aiLimit';

const VOICE = 'Kore';
const KEEP_FILES = 500;   // about 75 MB; the oldest are deleted first
export type Speaker = (text: string) => Promise<Buffer>;

function geminiSpeaker(): Speaker {
  const ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY, httpOptions: { apiVersion: 'v1beta', timeout: config.SPEECH_TIMEOUT_MS } });   // speech needs v1beta
  return async (text) => {
    await countAiRequest();
    for (const model of config.speechModels) {
      try {
        const r = await ai.interactions.create({
          model, input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
          response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: VOICE }] },
        } as never) as unknown as { output_audio?: { data?: string } };
        const wav = Buffer.from(r.output_audio?.data ?? '', 'base64');
        if (wav.subarray(0, 4).toString() === 'RIFF') return wav;
        logger.warn({ model }, 'speech model returned no audio');
      } catch (err) {
        logger.warn({ model, status: (err as { status?: number }).status }, 'speech failed');   // never the sentence: it has names and amounts
      }
    }
    throw new AppError(503, 'SPEECH_UNAVAILABLE', 'Reading aloud is not available right now');
  };
}

/** Mock mode: a short silence, so the screens behave as with real speech. */
export const silence = (() => {
  const samples = 4000, b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  return b;
})();

let speaker: Speaker | null = null;
export const setSpeaker = (s: Speaker | null) => { speaker = s; };
const running = new Map<string, Promise<Buffer>>();

export function speak(text: string): Promise<Buffer> {
  const key = crypto.createHash('sha256').update(`${VOICE}|${text}`).digest('hex');
  const same = running.get(key);   // the same sentence asked twice at once
  if (same) return same;
  const job = fetchOrMake(path.join(config.SPEECH_DIR, `${key}.wav`), text).finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

async function fetchOrMake(file: string, text: string) {
  const kept = await fs.readFile(file).catch(() => null);
  if (kept) { void fs.utimes(file, new Date(), new Date()).catch(() => undefined); return kept; }
  speaker ??= config.AI_PROVIDER === 'gemini' ? geminiSpeaker() : async () => silence;
  const wav = await speaker(text);
  try {
    await fs.mkdir(config.SPEECH_DIR, { recursive: true });
    await fs.writeFile(`${file}.new`, wav);
    await fs.rename(`${file}.new`, file);
    await tidy();
  } catch (err) { logger.warn({ err: (err as Error).message }, 'speech not kept'); }
  return wav;
}

async function tidy() {
  const names = (await fs.readdir(config.SPEECH_DIR)).filter((n) => n.endsWith('.wav'));
  if (names.length <= KEEP_FILES) return;
  const files = await Promise.all(names.map(async (n) => { const f = path.join(config.SPEECH_DIR, n); return { f, at: (await fs.stat(f)).mtimeMs }; }));
  files.sort((a, b) => a.at - b.at);
  await Promise.all(files.slice(0, files.length - KEEP_FILES).map(({ f }) => fs.rm(f, { force: true })));
}
