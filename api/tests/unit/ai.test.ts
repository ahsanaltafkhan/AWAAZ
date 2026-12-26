// The Gemini client against a small fake of Google's API (no internet or key), and mock mode.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createGeminiClient } from '../../src/modules/voice/geminiClient';
import { mockClient } from '../../src/modules/voice/mockClient';
import { inOwnersScript } from '../../src/modules/voice/audio';
import { validateIntent } from '../../src/modules/voice/catalogue';
import sentences from '../../src/modules/voice/mockSentences.json';
import { config } from '../../src/config';
import { hitCounter } from '../../src/platform/redis';
import { pktDate } from '../../src/platform/time';
import { wav } from '../helpers';

let server: http.Server, baseUrl: string;
let requests: { model: string; key: unknown; body: any }[] = [];
let replies: { status?: number; json?: unknown }[] = [];
beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ model: /models\/([^:]+)/.exec(req.url!)![1], key: req.headers['x-goog-api-key'], body: JSON.parse(body) });
      const r = replies.shift()!;
      res.writeHead(r.status ?? 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(r.status ? { error: { code: r.status, message: 'no' } } : { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(r.json) }] } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });
beforeEach(() => { requests = []; replies = []; });
const gemini = () => createGeminiClient({ apiKey: 'test-key', models: ['first', 'second'], baseUrl });

describe('gemini client', () => {
  it('stops at the daily limit without asking Google', async () => {
    const day = `ai:requests:${pktDate()}`;
    config.AI_DAILY_LIMIT = 1_000_000;
    const used = await hitCounter(day, 60);   // other tests may have counted already
    config.AI_DAILY_LIMIT = used + 1;
    try {
      replies = [{ json: { english: 'Ahmed paid' } }];
      expect((await gemini().translate('احمد نے پیسے دیے', 'ur')).english).toBe('Ahmed paid');
      await expect(gemini().translate('احمد نے پیسے دیے', 'ur')).rejects.toMatchObject({ code: 'AI_QUOTA', status: 429 });
      expect(requests).toHaveLength(1);
    } finally { config.AI_DAILY_LIMIT = 0; }
  });
  it('sends the recording as WAV and returns the transcript', async () => {
    replies = [{ json: { transcript: 'احمد نے پیسے دیے', clear: true } }];
    expect(await gemini().transcribe(wav(), 'ur')).toEqual({ transcript: 'احمد نے پیسے دیے', clear: true, model: 'first' });
    expect(requests[0].key).toBe('test-key');
    expect(requests[0].body.contents[0].parts[0].inlineData.mimeType).toBe('audio/wav');
    expect(requests[0].body.generationConfig.responseMimeType).toBe('application/json');
  });
  it('empty fields from the model count as "not said"', async () => {
    replies = [{ json: { actions: [{ type: 'payment.record', params: { customerName: 'احمد', amount: 2000, method: null, phone: '' } }] } }];
    const { intent } = await gemini().understand({ transcript: 'x', english: 'y' });
    expect(validateIntent(intent)).toMatchObject({ ok: true, actions: [{ missing: [], params: { amount: 2000 } }] });
    // The real API refuses this large schema, so it must be in the instructions, not enforced.
    expect(requests[0].body.generationConfig.responseJsonSchema).toBeUndefined();
    expect(requests[0].body.systemInstruction.parts[0].text).toContain('payment.record');
  });
  it('tries the second model when the first is out of quota', async () => {
    replies = [{ status: 429 }, { json: { english: 'hello' } }];
    expect(await gemini().translate('x', 'ps')).toEqual({ english: 'hello', model: 'second' });
  });
  it('English is heard in English letters and needs no translation request', async () => {
    replies = [{ json: { transcript: 'Ahmed paid 2000 rupees', clear: true } }];
    await gemini().transcribe(wav(), 'en');
    expect(requests[0].body.systemInstruction.parts[0].text).toContain('English letters');
    expect(await gemini().translate('Ahmed paid 2000 rupees', 'en')).toMatchObject({ english: 'Ahmed paid 2000 rupees' });
    expect(requests).toHaveLength(1);
  });
  it('says clearly when the free quota is used up', async () => {
    replies = [{ status: 429 }, { status: 429 }];
    await expect(gemini().translate('x', 'ur')).rejects.toMatchObject({ code: 'AI_QUOTA' });
  });
  it('stops at once on a wrong key', async () => {
    replies = [{ status: 403 }];
    await expect(gemini().translate('x', 'ur')).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(requests).toHaveLength(1);
  });
});

describe('mock mode', () => {
  it('every sentence in every language gives valid actions with nothing unknown', async () => {
    for (const s of sentences) for (const [language, text] of Object.entries(s.say)) {
      const transcript = text.replace('#', '03001234567');
      const { english } = await mockClient.translate(transcript, language as 'ur');
      expect(english, transcript).toBe(s.english);
      expect(validateIntent((await mockClient.understand({ transcript, english })).intent), transcript).toMatchObject({ ok: true });
    }
  });
  it('an unknown sentence is unsupported, never a guess', async () => {
    expect((await mockClient.understand({ transcript: 'کچھ اور', english: '' })).intent).toMatchObject({ actions: [{ type: 'unsupported' }] });
  });
  it('fills a missing price from the answer', async () => {
    const pending = { actions: [{ type: 'invoice.create', params: { customerName: 'احمد', items: [{ productName: 'x', qty: 1 }] } }], missing: ['items[0].unitPrice'], question: '' };
    expect((await mockClient.understand({ transcript: '12000', english: '', pending })).intent).toMatchObject({ actions: [{ params: { items: [{ unitPrice: 12000 }] } }] });
  });
});

it('only accepts text in the letters of the chosen language', () => {
  expect(inOwnersScript('احمد نے پیسے دیے', 'ur')).toBe(true);
  expect(inOwnersScript('Ahmed ne paise diye', 'ur')).toBe(false);
  expect(inOwnersScript('अहमद ने पैसे दिए', 'ur')).toBe(false);
  expect(inOwnersScript('', 'ur')).toBe(false);
  expect(inOwnersScript('Ahmed paid 2000 rupees', 'en')).toBe(true);
  expect(inOwnersScript('احمد نے پیسے دیے', 'en')).toBe(false);
});
