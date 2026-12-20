// Chapter "AI Pipeline Design" and the voice sections of Implementation / Security.
// Tables are generated from the real artefacts: the exported catalogue schema, models_lock.json,
// language_support.json and the evaluation outputs in test_evidence/language_eval.
const fs = require('fs');
const path = require('path');
const { h2, h3, p, bullet, table, code, pending } = require('../lib');

const REPO = path.resolve(__dirname, '../../../..');
const readJson = (rel) => { const f = path.join(REPO, rel); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const LANG = { ur: 'Urdu', pa: 'Punjabi', ps: 'Pashto', bal: 'Balochi', sd: 'Sindhi', skr: 'Saraiki' };

exports.stages = () => [
  h2('The four stages'),
  p('A voice command passes through four stages. The first three run in the Python AI service (ai), which is stateless and has no database access. The fourth runs in the Node.js API, which owns every business rule.'),
  ...table(['Stage', 'Where', 'What it does', 'Implementation'], [
    ['1. Speech-to-text', 'AI service', 'Audio in the owner\'s language → native-script transcript and a confidence score', 'MMS-1b-all with the language\'s adapter; audio decoded in memory with PyAV (16 kHz mono); confidence = mean top probability of non-blank CTC frames'],
    ['2. Translation', 'AI service', 'Transcript → English', 'NLLB-200 (Urdu, Punjabi, Pashto, Sindhi); Marian model fine-tuned on Balochi'],
    ['3. Intent extraction', 'AI service', 'English → {"actions": [...]} following the action catalogue', 'Qwen2.5-1.5B-Instruct (PyTorch, CPU, greedy decoding). Prompt generated from the catalogue\'s JSON Schema'],
    ['4. Strict validation', 'Node API', 'Accepts only exact catalogue shapes; checks every value', 'validateIntent() in modules/voice/catalogue.ts; then resolve() turns names into records and decides what to ask'],
  ], [1.4, 1, 2.6, 3.6], 'The four stages of the voice pipeline'),
  p('The action catalogue is written once, in the Node API. A script (npm run export:catalogue) exports it as shared/intent.schema.json. The AI service builds its prompt from that file, so the model is never told about an action that the API cannot validate and execute.'),
  p('The LLM\'s output is never trusted: the API checks everything. It rejects unknown action types, unknown or extra fields (including "__proto__" and Mongo operators such as "$where"), wrong JSON types, more than five actions, and anything that is not an object. These cases are unit-tested in tests/unit/catalogue.test.ts. The AI output is stored as data (intentRaw) for audit, and only the validated, resolved copy can reach the executor.'),
];

exports.handling = () => [
  h2('Handling open-ended speech and failures'),
  ...table(['Situation', 'What the system does', 'Command status'], [
    ['Different phrasings of the same request', 'The LLM maps them to the same action; the evaluation measures this on 30 paraphrases', '—'],
    ['Several requests in one sentence', 'Up to five actions in order; a customer created in action 1 can be paid in action 2', 'awaiting_confirmation'],
    ['Correction ("1200, no, 1500")', 'The prompt keeps only the corrected value. Speaking again before confirming replaces the unconfirmed command', 'superseded (old)'],
    ['Question about the business', 'Read-only query actions are answered straight from MongoDB, without confirmation', 'answered'],
    ['Unrelated request (weather, jokes)', 'Polite refusal; nothing is executed', 'rejected (UNRELATED)'],
    ['Unsupported business request', 'Refusal naming the request', 'rejected (UNSUPPORTED)'],
    ['Missing information', 'Asks for exactly the missing value, e.g. "What is the price of dupatta?"; the spoken answer is sent with the earlier actions as context', 'needs_clarification'],
    ['Invalid value (negative amount)', 'Asks for that value again', 'needs_clarification'],
    ['Ambiguous or unknown name', 'Lists matching customers/products/suppliers (with last phone digits and dues) and offers "add new" where that makes sense', 'needs_choice'],
    ['Rule would fail (overpaying, not enough stock)', 'Refused before the confirmation card, with the reason and numbers', 'rejected'],
    ['Low-confidence transcription', 'Shows what was heard and asks the owner to repeat', 'needs_repeat'],
    ['AI service or broker unavailable', 'Clear error for voice; every other API keeps working', 'failed / HTTP 503'],
  ], [2.2, 4.4, 1.6], 'How the pipeline handles open-ended speech'),
  p('Confirmation is the only path to a business change. Interpreting a command never writes business data. It creates a pending action that expires after five minutes. Confirming is a single atomic MongoDB update (pending → confirmed, only if not expired), so a double tap cannot execute twice. A test fires two confirmations at the same time and checks that exactly one runs. Confirming then publishes command.confirmed, and the executor calls the same service functions the REST API uses.'),
];

exports.catalogue = () => {
  const s = readJson('shared/intent.schema.json');
  if (!s) return [h2('Action catalogue and JSON schemas'), pending('run npm run export:catalogue')];
  const rows = s.properties.actions.items.anyOf.map((v) => {
    const t = v.properties.type.const;
    const params = Object.entries(v.properties.params.properties).map(([k, d]) => {
      const type = d.type === 'array' ? `[${Object.keys(d.items.properties).join(', ')}]` : (d.anyOf?.[0]?.enum ? 'enum' : d.anyOf?.[0]?.type ?? '');
      return `${k}: ${type}`;
    }).join('; ') || '—';
    return [t, s['x-catalogue'][t].kind, s['x-catalogue'][t].description, params];
  });
  return [
    h2('Action catalogue and JSON schemas'),
    p(`The catalogue has ${rows.length} action types: ${rows.filter((r) => r[1] === 'change').length} business changes (always confirmed), ${rows.filter((r) => r[1] === 'query').length} read-only questions and 2 non-executable outcomes. Each has an implementation and an API test in tests/api/voice.test.ts ("every catalogue action works by voice").`),
    ...table(['Action', 'Kind', 'Meaning', 'Parameters (all nullable in the AI schema)'], rows, [1.8, 0.8, 2.4, 3.8], 'Action catalogue (generated from shared/intent.schema.json)'),
    p('Required parameters are enforced by the API, not by the JSON Schema: the model must send every parameter, using null for anything the owner did not say. A null required value becomes a clarification question instead of a guess. The schema entry for payment.record shows the pattern:'),
    ...code(JSON.stringify(s.properties.actions.items.anyOf.find((v) => v.properties.type.const === 'payment.record'), null, 1).split('\n').slice(0, 24).join('\n')),
  ];
};

exports.models = () => {
  const lock = readJson('ai/models_lock.json');
  const sup = readJson('docs/report/references/language_support.json');
  const out = [h2('Model selection, versions and licences')];
  if (!lock) return [...out, pending('download models')];
  const role = { 'facebook/mms-1b-all': 'Speech-to-text (5 adapters)', 'facebook/nllb-200-distilled-600M': 'Translation ur/pa/ps/sd → en', 'shehzadkhalid04/balochi-english-v2': 'Translation bal → en', 'Qwen/Qwen2.5-1.5B-Instruct': 'Intent extraction (PyTorch, bfloat16)', 'Qwen/Qwen2.5-0.5B-Instruct': 'Smaller intent model: evaluated, rejected (19/40)' };
  out.push(...table(['Model (Hugging Face)', 'Revision', 'Licence', 'Role'], Object.entries(lock).map(([k, v]) => [k, v.revision.slice(0, 12), v.license, role[k] ?? '']), [3, 1.4, 1.2, 2.6], 'Models actually used, pinned to exact revisions (ai/models_lock.json)'));
  out.push(p('All models are free and open, run locally on the CPU and need no paid API. MMS-1b-all and NLLB-200 are CC-BY-NC-4.0 (non-commercial), which fits an academic project; a commercial product would have to replace them. Software: torch 2.15.0 (CPU), transformers 5.27.1, PyAV 19.1.0, FastAPI 0.168.1. The models take about 7.9 GB on D: in the Hugging Face cache (models evaluated but not used are included in that figure).'));
  if (sup) {
    const names = { 'mms-1b-all (ASR)': 'MMS-1b-all (speech)', 'whisper (ASR)': 'Whisper (speech)', 'nllb-200 (MT)': 'NLLB-200 (translation)' };
    out.push(...table(['Language', ...Object.values(names)], Object.keys(LANG).map((l) => [LANG[l], ...Object.keys(names).map((m) => (sup[m][l] ?? []).join(', ') || 'none')]), [1.2, 2.6, 1.6, 1.6], 'Language support checked from each model\'s published metadata (scripts/check_languages.py)'));
  }
  out.push(p('Choices. MMS-1b-all was chosen over Whisper because one model covers five of the six languages, including Balochi, through small per-language adapters (about 8 MB each), while Whisper has no Balochi. NLLB-200 has no Balochi, Saraiki or Shahmukhi Punjabi. Balochi therefore uses a community Balochi→English model (Apache-2.0). MMS writes Punjabi in Gurmukhi, which NLLB translates directly; a rule-based transliterator (app/translit.py) shows the transcript to the owner in Shahmukhi. Qwen2.5-1.5B-Instruct (Apache-2.0) is small enough to run on a laptop CPU. The first plan ran its 4-bit GGUF build with llama.cpp, which can constrain output to the JSON Schema; the prebuilt llama-cpp-python wheel crashed with an illegal-instruction error because it needs AVX-512, which this laptop\'s i7-1255U lacks. The model therefore runs in PyTorch: the fixed part of the prompt (rules, catalogue, examples) is processed once at start-up and its key/value cache reused, so each request only processes the owner\'s sentence. It is loaded in bfloat16 (about 3.1 GB) because the laptop could not commit the 6 GB that 32-bit weights need. Without a grammar the model can produce malformed or invented output, which is exactly what stage 4 catches.'));
  out.push(p('Saraiki is not supported. No openly licensed Saraiki speech-recognition or Saraiki→English translation model was found: MMS-1b-all, Whisper and NLLB-200 do not include it, and the Saraiki models found on the Hub are non-commercial or unlicensed. The language can still be selected for the interface, but voice commands answer LANGUAGE_UNSUPPORTED. Five of the six languages work end to end, which meets the requirement.'));
  return out;
};

exports.evaluation = () => {
  const dir = 'docs/report/test_evidence/language_eval';
  const intent = readJson(`${dir}/intent_english.json`);
  const text = readJson(`${dir}/text_pipeline.json`);
  const stt = readJson(`${dir}/stt_fleurs.json`);
  const audio = readJson(`${dir}/audio_e2e.json`);
  const out = [h2('Per-language evaluation'), p('Evaluation runs with ai/scripts/evaluate.py, and the tables below are generated from its output files. There are four parts: intent robustness on 30 English paraphrases, translation and intent on 10 typed commands per language, speech recognition on public FLEURS recordings, and the full pipeline on recorded commands.')];
  if (intent) {
    const s = intent.summary; const n = s.cases;
    out.push(...table(['Engine', 'Correct action types', 'Types and key parameters'], [
      ['Rule-based mock', `${s.mock.types}/${n}`, `${s.mock.full}/${n}`], [`LLM (${s.model.split('@')[0]})`, `${s.llm.types}/${n}`, `${s.llm.full}/${n}`],
    ], [3, 2, 2], `Intent extraction on ${n} English commands (median LLM time ${s.llm.medianMs} ms on CPU)`));
  } else out.push(pending('evaluate.py intent'));
  if (stt) {
    const rows = ['ur', 'pa', 'ps', 'sd'].map((l) => { const rs = stt.rows.filter((r) => r.lang === l); const m = (k) => (rs.reduce((a, r) => a + r[k], 0) / rs.length); return [LANG[l], rs.length, m('wer').toFixed(2), m('cer').toFixed(2), m('confidence').toFixed(2), m('rtf').toFixed(2)]; });
    out.push(...table(['Language', 'Utterances', 'WER', 'CER', 'Confidence', 'RTF'], rows, [1.4, 1, 1, 1, 1.2, 1], 'Speech-to-text on FLEURS dev (read speech; WER = word error rate, CER = character error rate, RTF = processing time / audio length)'));
  } else out.push(pending('evaluate.py fleurs'));
  if (text) {
    const rows = ['ur', 'pa', 'ps', 'sd', 'bal'].map((l) => { const rs = text.rows.filter((r) => r.lang === l); return [LANG[l], `${rs.filter((r) => r.typeOk).length}/${rs.length}`, `${rs.filter((r) => r.paramsOk).length}/${rs.length}`]; });
    out.push(...table(['Language', 'Correct action types', 'Types and key parameters'], rows, [2, 2, 2], 'Translation + intent on 10 typed commands per language'));
    out.push(p('The native-language sentences were drafted with an AI assistant from the same 10 English commands, so these numbers measure translation and intent only. They should be checked by native speakers; the Balochi sentences are the least certain.'));
    const ok = (l) => text.rows.filter((r) => r.lang === l && r.typeOk).length;
    const ex = text.rows.find((r) => r.lang === 'bal' && !r.typeOk);
    out.push(p(`Failure discussion. Errors come mostly from translation, not from intent extraction: the same commands in English are understood far more often (previous table). Urdu (${ok('ur')}/10) and Pashto (${ok('ps')}/10) translate best with NLLB-200. Punjabi (${ok('pa')}/10) is written in Shahmukhi here but NLLB only has Gurmukhi-script Punjabi, so the Shahmukhi text is translated through the Urdu path and quantities and names are often lost. Sindhi reaches ${ok('sd')}/10. Balochi (${ok('bal')}/10) works technically end to end but the only open Balochi→English model garbles most sentences${ex ? ` (for example "${ex.english}")` : ''}; the owner is protected because a wrong interpretation is shown for confirmation and never executed on its own. Numbers and amounts survive translation best, which is why the confirmation card shows them prominently.`));
  } else out.push(pending('evaluate.py text'));
  if (audio && audio.rows.length) {
    const rows = ['ur', 'pa', 'ps', 'sd', 'bal'].map((l) => { const rs = audio.rows.filter((r) => r.lang === l); return rs.length ? [LANG[l], rs.length, (rs.reduce((a, r) => a + r.wer, 0) / rs.length).toFixed(2), `${rs.filter((r) => r.typeOk).length}/${rs.length}`, `${rs.filter((r) => r.paramsOk).length}/${rs.length}`] : [LANG[l], 0, '—', '—', '—']; });
    out.push(...table(['Language', 'Recordings', 'WER', 'Correct types', 'Types + parameters'], rows, [1.6, 1.2, 1, 1.4, 1.6], 'End-to-end on recorded commands'));
  } else out.push(pending('recorded commands: at least 10 per language, read aloud by native speakers (ai/eval/recordings/<lang>/c01..c10), then evaluate.py audio'));
  return out;
};

exports.mock = () => [
  h2('Mock mode'),
  p('With AI_ENGINE=mock (or .\\run.ps1 -Mock), the AI service needs no models, no GPU and no internet. Text injection replaces speech recognition. Translation uses a phrasebook of the demo sentences in each language, with English passed through unchanged. Intent uses a rule-based parser covering the common phrasings of every action. The response has the same shape as the real engine\'s, so the API cannot tell them apart. The Node tests go one step further and replace the AI client with a scripted fake, which is how the tests feed the API deliberately broken AI output.'),
  p('Text injection is controlled by VOICE_TEXT_INPUT, which is on by default for development and the automated tests. The owner interface itself only records audio.'),
];

exports.groq = () => [
  h2('Groq engine (hosted free tier)'),
  p('The local models need about 7 GB of memory and several minutes to load on the development laptop, and its CPU has no native bfloat16 support. The service therefore has a third engine, AI_ENGINE=groq, which runs the same stages on Groq\'s free tier. The assignment allows free tiers, and Groq hosts open-weight models behind an OpenAI-compatible API, so no paid service is used. The API key is read from GROQ_API_KEY in .env and never leaves the AI service.'),
  ...table(['Stage', 'Model (Groq)', 'Licence of the model', 'Notes'], [
    ['Speech-to-text', 'whisper-large-v3', 'MIT', 'Urdu, Punjabi, Pashto, Sindhi; confidence from segment log-probabilities'],
    ['Translation', 'openai/gpt-oss-20b', 'Apache-2.0', 'Prompted to translate faithfully and keep names and amounts'],
    ['Intent', 'openai/gpt-oss-120b (fallback gpt-oss-20b)', 'Apache-2.0', 'Same prompt and catalogue as the local Qwen model'],
    ['Balochi (all stages but intent)', 'local MMS-1b-all + Marian', 'CC-BY-NC-4.0 / Apache-2.0', 'Whisper has no Balochi; loaded on the first Balochi command'],
  ], [1.6, 1.8, 1.4, 3.2], 'Groq engine: hosted models and the local fallback for Balochi'),
  p('Model names are configurable (GROQ_STT_MODEL, GROQ_LLM_MODEL) and checked against Groq\'s model list at start-up, so a retired model fails at once rather than on the first command. A used-up free quota (HTTP 429), a wrong key or a network failure becomes a clear message for the owner (AI_RATE_LIMITED, AI_PROVIDER_AUTH, AI_PROVIDER_UNREACHABLE). The Node API validates the JSON exactly as before. Free-tier limits measured on the project account (December 2026, from Groq\'s x-ratelimit headers): 100 requests per day and 8,000 tokens per minute per model. The intent prompt (catalogue and examples) is about 3,500 tokens, so the per-minute token limit is reached first. Translation therefore uses a second model with its own quota, a 429 with a short reset time is waited out (up to 30 s) instead of failing, and intent falls back to gpt-oss-20b when the main model\'s daily quota is used up. About 100 commands a day fit. Limitation: quotas are set by Groq and can change; the local and mock engines remain available offline. Tests: ai/tests/test_groq_engine.py runs the engine against a fake Groq server (no key or internet needed).'),
];

exports.audioUpload = () => [
  h2('Audio recording and upload'),
  ...table(['Control', 'Value', 'Where enforced'], [
    ['Formats', 'webm/ogg/wav/mpeg/mp4/aac by MIME type; anything else → 415', 'API (multer fileFilter)'],
    ['Size', '2 MB → 413 AUDIO_TOO_LARGE', 'API (multer limits) and AI service'],
    ['Duration', '0.4–30 s, measured by decoding (the declared length is not trusted; decoding stops past 30 s)', 'AI service (app/audio.py)'],
    ['Silence / not audio', 'AUDIO_SILENT / AUDIO_INVALID', 'AI service'],
    ['File name', 'Random UUID in data/audio/<tenantId>/; the client\'s name is ignored', 'API'],
    ['Service-to-service', 'Shared secret header (AI_SERVICE_TOKEN), compared in constant time', 'AI service'],
  ], [1.6, 4.2, 2.4], 'Audio upload controls'),
];

exports.retention = () => [
  h2('Audio-retention policy'),
  p('Raw audio is kept only as long as it is needed for interpretation. The API saves the upload under a random name, the pipeline worker sends it to the AI service, and the file is deleted in a finally block whatever the outcome. The command keeps audioDeletedAt as proof. The AI service decodes audio in memory and never writes it to disk. As a backstop, the API removes any audio file older than ten minutes every five minutes, for example after a crash. What remains is the transcript, the English translation and the actions, which the owner sees in the command history. A test checks that the file exists while the command is processed and is gone afterwards.'),
];

exports.confirmation = () => [
  h2('Confirmation and ambiguity handling'),
  p('The confirmation card is built from the resolved actions. Each action carries the customer (with "new" when it will be created), items with quantity, unit price and line total, the bill total, and for payments and reminders the customer\'s current dues. The owner can only confirm or cancel. An ambiguous name produces a choice list; choosing re-runs the resolver with the owner\'s pick, and the result can be another question, a rejection or the confirmation card.'),
];
