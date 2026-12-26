// Checks the real contents of an uploaded recording. The browser's file name and type are not trusted.
import { config } from '../../config';
import { AppError } from '../../platform/errors';
import type { Language } from '../businesses/business.model';

/** Accepts only a 16-bit PCM WAV of 0.5 s up to the limit that contains sound. Returns its length in seconds. */
export function checkWav(buf: Buffer): number {
  const fail = (message: string) => { throw new AppError(422, 'BAD_AUDIO', message); };
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') fail('Audio must be a WAV file');
  let byteRate = 0, bits = 0, format = 0;
  // A WAV file is a list of chunks: 4 letters, a size, then the content. We need "fmt " and "data".
  for (let pos = 12; pos + 8 <= buf.length;) {
    const id = buf.toString('ascii', pos, pos + 4), size = buf.readUInt32LE(pos + 4), start = pos + 8;
    if (id === 'fmt ' && size >= 16 && start + 16 <= buf.length) {
      format = buf.readUInt16LE(start); byteRate = buf.readUInt32LE(start + 8); bits = buf.readUInt16LE(start + 14);
    }
    if (id === 'data') {
      if (format !== 1 || bits !== 16 || !byteRate) fail('Audio must be 16-bit PCM WAV');
      const end = Math.min(start + size, buf.length), seconds = (end - start) / byteRate;
      if (seconds < 0.5) fail('The recording is too short');
      if (seconds > config.AUDIO_MAX_SECONDS + 0.5) fail(`The recording must be ${config.AUDIO_MAX_SECONDS} seconds or less`);
      let sum = 0, n = 0;
      for (let i = start; i + 1 < end; i += 2) { sum += buf.readInt16LE(i) ** 2; n++; }
      if (Math.sqrt(sum / n) < 60) throw new AppError(422, 'NO_SPEECH', 'No sound was recorded');
      return seconds;
    }
    pos = start + size + (size % 2);
  }
  throw new AppError(422, 'BAD_AUDIO', 'The file has no sound data');
}

/** Models sometimes write Urdu in Hindi or Roman letters. The owner cannot read that, so it is refused. English is the other way round. */
export function inOwnersScript(text: string, language: Language): boolean {
  const script = language === 'en' ? /\p{Script=Latin}/u : /\p{Script=Arabic}/u;
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length > 0 && letters.filter((c) => script.test(c)).length > letters.length / 2;
}
