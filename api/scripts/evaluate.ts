// Per-language evaluation of the voice pipeline with REAL recordings and the real Gemini API.
//   1. put WAV files in api/eval/audio and describe them in api/eval/manifest.json (see manifest.example.json);
//   2. npm run evaluate      (20 s pause between recordings, to stay inside the free limit)
// Writes docs/report/test_evidence/language_evaluation.md. Mock mode is refused: it proves nothing about speech.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config';
import { createGeminiClient } from '../src/modules/voice/geminiClient';
import { checkWav, inOwnersScript } from '../src/modules/voice/audio';
import { validateIntent } from '../src/modules/voice/catalogue';
import { normalizeName } from '../src/platform/text';
import type { Language } from '../src/modules/businesses/business.model';

interface Test { file: string; language: Language; transcript: string; actions: { type: string; params: object }[] }
const dir = path.resolve(__dirname, '../eval');
const words = (s: string) => normalizeName(s.replace(/[؟!?]/g, ' ')).split(' ').filter(Boolean);

/** Word errors = the fewest words to change, add or drop to get from what was said to what was written. */
function wordErrors(said: string[], written: string[]) {
  let row = [0, ...written.map((_, i) => i + 1)];
  said.forEach((w, i) => {
    const next = [i + 1];
    written.forEach((v, j) => next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (w === v ? 0 : 1))));
    row = next;
  });
  return row.at(-1)!;
}
const numbers = (v: unknown): number[] => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.keys(v).sort().flatMap((k) => numbers((v as any)[k])) : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  if (config.AI_PROVIDER !== 'gemini') throw new Error('Set AI_PROVIDER=gemini and GEMINI_API_KEY in .env first');
  const ai = createGeminiClient({ apiKey: config.GEMINI_API_KEY, models: config.geminiModels });
  const tests: Test[] = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const rows: { t: Test; heard: string; got: string; said: number; errors: number; actions: boolean; numbers: boolean }[] = [];
  for (const [i, t] of tests.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 20_000));
    let heard = '', got: { type: string; params: object }[] = [], problem = '';
    try {
      const wav = fs.readFileSync(path.join(dir, 'audio', t.file));
      checkWav(wav);
      const h = await ai.transcribe(wav, t.language);
      heard = h.transcript;
      if (!h.clear || !inOwnersScript(heard)) problem = 'asked to repeat';
      else {
        const { english } = await ai.translate(heard, t.language);
        const v = validateIntent((await ai.understand({ transcript: heard, english })).intent);
        if (v.ok) got = v.actions; else problem = `rejected: ${v.reason}`;
      }
    } catch (err) { problem = (err as Error).message; }
    const right = same(t.actions.map((a) => a.type), got.map((a) => a.type));
    rows.push({ t, heard, got: problem || got.map((a) => a.type).join(', '), said: words(t.transcript).length, errors: wordErrors(words(t.transcript), words(heard)),
      actions: right, numbers: right && same(t.actions.map((a) => numbers(a.params)), got.map((a) => numbers(a.params))) });
    console.log(t.file, right ? 'right' : `WRONG (${problem || got.map((a) => a.type)})`);
  }
  const pct = (n: number, d: number) => `${Math.round((100 * n) / d)}%`;
  const out = [`# Voice evaluation per language (${new Date().toISOString().slice(0, 16)} UTC, ${config.geminiModels[0]})`, '',
    '| Language | Recordings | Word error rate | Right actions | Right actions and numbers |', '|---|---|---|---|---|'];
  for (const l of new Set(tests.map((t) => t.language))) {
    const r = rows.filter((x) => x.t.language === l), sum = (f: (x: (typeof r)[0]) => number) => r.reduce((a, x) => a + f(x), 0);
    out.push(`| ${l} | ${r.length} | ${pct(sum((x) => x.errors), sum((x) => x.said))} | ${pct(sum((x) => +x.actions), r.length)} | ${pct(sum((x) => +x.numbers), r.length)} |`);
  }
  out.push('', '## Every recording', '', '| File | Said | Written by Gemini | Actions | Right |', '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.t.file} | ${r.t.transcript} | ${r.heard} | ${r.got} | ${r.numbers ? 'yes' : r.actions ? 'numbers wrong' : 'no'} |`), '');
  const file = path.resolve(__dirname, '../../docs/report/test_evidence/language_evaluation.md');
  fs.writeFileSync(file, out.join('\n'));
  console.log(out.slice(0, 10).join('\n'), `\n-> ${file}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
