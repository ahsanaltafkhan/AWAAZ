// Mock mode: works with no internet, key or microphone (demo safety net, tests, CI).
// It knows a fixed set of sentences in every language and gives the answer Gemini should give.
import { AppError } from '../../platform/errors';
import sentences from './mockSentences.json';
import type { AiClient } from './aiClient';

interface Sentence { say: Record<string, string>; english: string; actions: { type: string; params: object }[] }
const PHONE = /(?:\+92|0)3\d{9}/;
const clean = (s: string) => s.normalize('NFKC').replace(PHONE, '#').replace(/[.,!?؟۔،'"]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

const known = new Map<string, Sentence>();
for (const s of sentences as Sentence[]) for (const text of [...Object.values(s.say), s.english]) known.set(clean(text), s);

export const mockClient: AiClient = {
  async transcribe() {
    throw new AppError(422, 'MOCK_NO_AUDIO', 'Mock mode cannot hear audio. Type the sentence instead.');
  },
  async translate(transcript) {
    return { english: known.get(clean(transcript))?.english ?? transcript, model: 'mock' };
  },
  async understand({ transcript, pending }) {
    // Answer to a question such as "How much?": put the number into the missing field.
    const number = transcript.match(/\d+/)?.[0];
    const field = pending?.missing[0]?.split('.').pop() ?? '';
    const isText = ['name', 'unit', 'paid', 'customerName', 'productName', 'text', 'newName', 'reason', 'takenBy', 'address', 'familyName'].includes(field) && !known.has(clean(transcript));
    if (pending && (number || isText)) {
      const actions = JSON.parse(JSON.stringify(pending.actions));
      const target = /^items\[(\d+)\]/.exec(pending.missing[0]);
      const isPhone = field === 'phone';   // a phone number keeps its leading 0, so it is text, not a Number
      // "paid" is a yes/no answer: the Urdu words for paid, unless the answer says not (نہیں).
      const value = field === 'paid' ? (/ادا|ورکړ|ڏيو|ݙیو|paid/i.test(transcript) && !/بعد|وروسته|پوءِ|نہیں|نئیں|نه|later|not|unpaid/i.test(transcript) ? 'paid' : 'unpaid')
        : isText ? transcript.trim() : isPhone ? number : Number(number);
      const params = actions.find((a: any) => (target ? a.params.items : isPhone ? a.type === 'customer.create' : !(field in a.params)))?.params;
      if (params) (target ? params.items[Number(target[1])] : params)[field] = value;
      return { intent: { actions }, model: 'mock' };
    }
    const hit = known.get(clean(transcript));
    if (!hit) return { intent: { actions: [{ type: 'unsupported', params: { request: transcript.slice(0, 80) } }] }, model: 'mock' };
    const phone = transcript.match(PHONE)?.[0];
    return { intent: JSON.parse(JSON.stringify({ actions: hit.actions }).replaceAll('"#phone"', phone ? `"${phone}"` : 'null'), (_k, v) => v ?? undefined), model: 'mock' };
  },
};
