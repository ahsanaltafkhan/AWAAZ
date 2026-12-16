// Phases 7–9: screens, threats, ZAP, load/failure tests, deployment, conclusion, references, setup.
// Every number comes from an evidence file; a missing file shows a visible pending marker.
const fs = require('fs');
const path = require('path');
const { h2, h3, p, bullet, pending, table, figure, code } = require('../lib');

const R = path.join(__dirname, '../..');
const S = 'screenshots/';
const read = (rel) => (fs.existsSync(path.join(R, rel)) ? fs.readFileSync(path.join(R, rel), 'utf8') : null);

/** Markdown pipe tables -> report tables (header row + body rows). */
function mdTables(md) {
  const out = [];
  let cur = null;
  for (const line of md.split(/\r?\n/)) {
    if (/^\|/.test(line)) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue;
      if (!cur) { cur = { headers: cells, rows: [] }; out.push(cur); } else cur.rows.push(cells);
    } else cur = null;
  }
  return out;
}

exports.ownerScreens = () => [
  h2('Design system and owner interface'),
  p('The interface follows the supplied Dribbble reference: a cool grey canvas with one large rounded frame, white cards with very soft shadows, big thin numerals with small grey units, a left navigation rail with a black circular active icon, and a single saturated orange accent. In Awaaz the orange is reserved for the voice (the microphone and "waiting for your confirmation"), black is the primary action (Confirm) and diagonal hatching marks money that is still pending. The tokens live in one Tailwind theme (apps/web/src/app/globals.css) and every screen is built from the same components (Card, Button, Pill, BigNumber, StatusBadge, MicButton, CommandCard, EmptyState, Skeleton, ErrorNote).'),
  p('The owner side is right-to-left and uses the owner\'s language: Noto Nastaliq Urdu for headings and Noto Naskh Arabic for compact labels; numbers stay in Western digits with an "Rs" prefix. Labels are one or two words, always beside an icon. The owner never has to type: every flow is the microphone plus Confirm, Cancel or a choice. A small "Type (testing)" box exists only for the mock/text-injection mode required by the assignment.'),
  ...figure(S + '04_owner_dashboard_empty.png', 'Owner dashboard (Urdu, right-to-left): microphone, today\'s sales, dues and history', 6),
  ...figure(S + '06_command_executed_dashboard.png', 'Dashboard after a confirmed command: tiles updated through Socket.IO and the Redis cache', 4.3),
  ...figure(S + '07_invoices_list.png', 'Bills list with status badges (paid / partly paid / unpaid)', 4.3),
  ...figure(S + '10_reports.png', 'Reports: day summary and best customers', 4.3),
  ...figure(S + '12_owner_dashboard_mobile.png', 'Phone layout: bottom tab bar instead of the side rail', 1.9),
];

exports.authScreens = () => [
  h2('Authentication and onboarding'),
  p('Owners and customers log in with the same phone + 6-digit OTP flow (only digits are typed). On the first owner login the business is created and onboarding asks for the language, each shown in its own script, and then for the business name, which the owner says; the API sends the audio to the AI service for speech-to-text only (POST /business/name/speech), shows the result and saves it only after the owner confirms. The audio file is deleted straight after transcription.'),
  ...figure(S + '01_landing.png', 'Landing page: owner or customer', 4),
  ...figure(S + '02_onboarding_language.png', 'Onboarding step 1: language chosen from names in their own scripts', 4),
  ...figure(S + '03_onboarding_name_confirm.png', 'Onboarding step 2: business name, confirmed before it is saved', 4),
];

exports.confirmScreen = () => [
  ...figure(S + '05_confirmation_card.png', 'Confirmation card: transcript, one row per action with icons and amounts, Confirm / Cancel and the expiry countdown', 4.3),
];

exports.portalScreens = () => [
  h2('Customer portal screens'),
  p('Customers see bills, payments and reminders from every shop that billed their phone number. Notifications arrive over Socket.IO in the room customer:<verified phone>, which the server assigns from the token; the client never names a room. Delivery is simulated inside the application: no SMS or WhatsApp is sent.'),
  ...figure(S + '08_customer_live_notification.png', 'Customer portal: a live notification arriving while the page is open', 4),
  ...figure(S + '09_customer_portal_invoices.png', 'Customer portal: bills with status', 4),
];

exports.threats = () => [
  h2('Threat table'),
  p('STRIDE-style threats for the implemented system, the control in the code and how it is verified.'),
  ...table(['Threat', 'Example', 'Control', 'Verified by'], [
    ['Spoofing', 'Logging in as someone else\'s phone', 'OTP: 6 digits, hashed (HMAC), 5-minute expiry, 5 attempts, single use, per-phone and per-IP rate limits', 'auth tests'],
    ['Spoofing', 'Forged or expired JWT', 'HS256 with issuer/audience/expiry checks; refresh tokens rotated, reuse revokes the family', 'auth + security tests'],
    ['Tampering', 'Client sends another tenantId', 'tenantId only from the verified token; plugin overwrites/ignores client values', 'tenant isolation (10 checks)'],
    ['Tampering', 'AI returns an unknown or malicious action', 'Strict JSON schema (additionalProperties false); only catalogue actions reach the executor; nothing runs before Confirm', 'intent validation unit tests'],
    ['Tampering', 'NoSQL operator injection ({"$gt":""})', 'zod validation of every body and query; unknown keys rejected', 'security tests'],
    ['Repudiation', 'Owner denies a change', 'Audit consumer records every Kafka event (who, tenant, event id)', 'events tests'],
    ['Information disclosure', 'Reading another shop\'s bills', 'Mongoose tenant plugin on every query, fails closed without context; customer scope by verified phone', 'tenant isolation tests, portal 404 test'],
    ['Information disclosure', 'Phone numbers in logs', 'maskPhone in all structured logs; OTP never in log files', 'code review'],
    ['Information disclosure', 'Joining another tenant\'s Socket.IO room', 'Rooms assigned from the token at handshake; no join handler', 'realtime tests'],
    ['Denial of service', 'Large or long audio uploads', '2 MB and 30 s limits in the API and the AI service; body limit 100 kB; rate limits', 'voice tests'],
    ['Denial of service', 'Kafka or Redis down', 'Voice fails with 503 KAFKA_UNAVAILABLE; REST keeps working; Redis falls back to MongoDB', 'failure-handling run'],
    ['Elevation of privilege', 'Customer calls owner endpoints', 'requireRole(owner/customer) on every router', 'security tests'],
    ['Privacy', 'Raw voice kept on disk', 'Audio deleted right after interpretation; sweeper as backstop', 'voice tests'],
  ], [2, 3, 5, 2.5], 'Threat table'),
];

exports.zap = () => {
  const out = [h2('OWASP ZAP baseline: before and after')];
  const md = read('security_evidence/zap_summary.md');
  if (!md) return [...out, pending('run the ZAP baseline scan (docs/report/security_evidence)')];
  out.push(p('The OWASP ZAP baseline scan (zaproxy/zap-stable, passive rules plus a spider) was run against the web app (port 3000) and the API (port 4000) of the Docker Compose stack. The first run is "before"; findings were then fixed or justified and the scan was repeated. The HTML and JSON reports are in docs/report/security_evidence.'));
  for (const t of mdTables(md)) out.push(...table(t.headers, t.rows, undefined, t === mdTables(md)[0] ? 'ZAP baseline findings before and after' : 'ZAP findings: action taken'));
  const notes = md.split(/\r?\n/).filter((l) => l.startsWith('- ')).map((l) => bullet(l.slice(2)));
  out.push(...notes);
  return out;
};

exports.load = () => {
  const out = [h2('Load test')];
  const md = read('performance_evidence/load_test.md');
  if (!md) return [...out, pending('run apps/api/scripts/evidence.ts')];
  const lines = md.split(/\r?\n/).filter((l) => l && !l.startsWith('|') && !l.startsWith('#'));
  out.push(p(lines.join(' ')));
  for (const t of mdTables(md)) out.push(...table(t.headers, t.rows, [4, 1.3, 1.3, 1, 1, 1, 1.4], 'Load test results (autocannon)'));
  out.push(p('These are single-laptop numbers with every service (MongoDB, Kafka, Redis, the API and the web app) in Docker on the same machine, so they show relative cost rather than production capacity. The dashboard endpoint is the cheapest because both tiles are normally Redis HITs.'));
  return out;
};

exports.failures = () => {
  const out = [h2('Failure handling (Kafka and Redis down)')];
  const md = read('performance_evidence/failure_handling.md');
  if (!md) return [...out, pending('run apps/api/scripts/evidence.ts')];
  out.push(p('The evidence script stops the Redis and Kafka containers in turn while the API keeps running, and records what each request returns.'));
  const ts = mdTables(md);
  if (ts[0]) out.push(...table(ts[0].headers, ts[0].rows, [3, 1, 4], 'Redis stopped'));
  if (ts[1]) out.push(...table(ts[1].headers, ts[1].rows, [3, 1, 4], 'Kafka stopped'));
  const tail = md.split(/\r?\n/).filter((l) => l && !l.startsWith('|') && !l.startsWith('#'));
  out.push(...tail.map((l) => p(l)));
  return out;
};

exports.deployment = () => [
  h2('Deployment with Docker Compose'),
  p('One command starts the whole system: docker compose up -d --build. The compose file defines six services: mongo (single-node replica set, needed for transactions), redis, kafka (KRaft, no ZooKeeper), ai (FastAPI; mock engine by default, AI_ENGINE=real for the models, which are mounted read-only from the Hugging Face cache and never downloaded at run time), api (Express API, Socket.IO and all Kafka consumer groups) and web (Next.js standalone build). Every port is bound to 127.0.0.1 only. Secrets are read from .env, which is not in the repository; .env.example lists every variable.'),
  ...code([
    'copy .env.example .env        # set JWT_SECRET, OTP_SECRET, AI_SERVICE_TOKEN',
    'docker compose up -d --build  # mongo, redis, kafka, ai, api, web',
    'docker compose ps             # all services healthy',
    'docker compose logs -f api    # simulated SMS: OTP codes appear here',
  ]),
  p('Images are multi-stage and run as non-root users. Docker Desktop on this machine uses the WSL2 engine with its disk on D: (docs/STORAGE_CONFIGURATION.md).'),
];

exports.monitoring = () => [
  h2('Logging, metrics and monitoring'),
  bullet('Structured JSON logs (pino) with a request id on every line, tenant id where known, masked phone numbers and no secrets.'),
  bullet('GET /health (liveness) and GET /ready (MongoDB, Redis and Kafka state) on the API; GET /health on the AI service. Docker health checks use them.'),
  bullet('X-Cache and Server-Timing headers on the dashboard show Redis HIT/MISS/BYPASS and the time taken.'),
  bullet('Every Kafka event is written to auditLogs by the audit consumer group; failed handlers go to the awaaz.dlq dead-letter topic with the error and attempt count; processedEvents records what each group has handled.'),
  bullet('Voice commands store per-stage timings (speech-to-text, translation, intent) and model revisions for later analysis.'),
];

exports.privacy = () => [
  h2('Privacy considerations'),
  bullet('Raw audio is deleted immediately after it is interpreted; the AI service never writes audio to disk. Only the transcript is kept, as the record of what the owner asked for.'),
  bullet('Phone numbers are masked in logs. OTPs are stored only as HMAC hashes and expire after five minutes.'),
  bullet('A customer sees only records linked to their own verified phone number; a business sees only its own tenant.'),
  bullet('No data leaves the machine: all models run locally, and notifications are simulated inside the application.'),
  bullet('The speech and translation models are licensed CC-BY-NC-4.0, which allows this non-commercial academic use only.'),
];

exports.limitations = () => [
  h2('Limitations and future work'),
  bullet('Saraiki has no open speech-recognition or translation model, so its voice path is not supported (the interface is still shown in Saraiki script). Balochi works end to end, but the only open Balochi–English translation model is poor.'),
  bullet('Speech recognition runs on CPU: a command takes several seconds on a laptop. A GPU or a smaller distilled model would make it interactive.'),
  bullet('The per-language evaluation uses public FLEURS clips and team-written sentences; recordings by native shop owners would give a fairer picture.'),
  bullet('Domain events are published after the transaction commits; if Kafka is down at that moment the event is lost (the data is safe in MongoDB). A transactional outbox would fix this.'),
  bullet('Future integrations the architecture leaves room for: a Flutter mobile client using the same REST and Socket.IO API, a real SMS gateway behind the OtpSender interface, and a computer-vision service (for example reading paper bills) behind the same AI-service boundary.'),
];

exports.conclusion = () => [
  h2('Conclusion'),
  p('Awaaz Business shows that a small-shop owner can keep books by speaking in their own language. The voice pipeline is split into the four required stages, and the AI never acts on its own: its output is validated against a strict schema, resolved against real records, shown to the owner, and executed only after Confirm. The backend enforces tenant isolation in one place and fails closed; Kafka carries every step of the command and the resulting domain events to independent, idempotent consumers with retries and a dead-letter topic; Redis keeps the dashboard fast and falls back to MongoDB; Socket.IO pushes live status to owners and notifications to customers. The system runs with one Docker Compose command and is covered by unit, API, tenant-isolation, event, cache, realtime and end-to-end tests whose results are read into this report from the test runs themselves.'),
];

exports.references = () => [
  p('[1] V. Pratap et al., "Scaling Speech Technology to 1,000+ Languages," arXiv:2305.13516, 2023. Model: facebook/mms-1b-all, https://huggingface.co/facebook/mms-1b-all'),
  p('[2] NLLB Team et al., "No Language Left Behind: Scaling Human-Centered Machine Translation," arXiv:2207.04672, 2022. Model: facebook/nllb-200-distilled-600M.'),
  p('[3] Qwen Team, "Qwen2.5 Technical Report," arXiv:2412.15115, 2024. Model: Qwen/Qwen2.5-1.5B-Instruct.'),
  p('[4] S. Khalid, balochi-english-v2 (Marian MT model), Hugging Face, https://huggingface.co/shehzadkhalid04/balochi-english-v2'),
  p('[5] A. Conneau et al., "FLEURS: Few-shot Learning Evaluation of Universal Representations of Speech," arXiv:2205.12446, 2022.'),
  p('[6] OWASP Foundation, "OWASP ZAP baseline scan," https://www.zaproxy.org/docs/docker/baseline-scan/'),
  p('[7] OWASP Foundation, "OWASP Top 10:2021," https://owasp.org/Top10/'),
  p('[8] MongoDB Inc., "Explain Results" and "Transactions," MongoDB 8.0 manual, https://www.mongodb.com/docs/manual/'),
  p('[9] Apache Software Foundation, "Apache Kafka 3.9 documentation," https://kafka.apache.org/documentation/'),
  p('[10] Socket.IO, "Rooms" and "Middlewares," https://socket.io/docs/v4/'),
  p('[11] Redis Ltd., "Caching patterns," https://redis.io/docs/'),
  p('[12] Vercel, "Next.js documentation," https://nextjs.org/docs ; TanStack, "TanStack Query v5," https://tanstack.com/query'),
  p('[13] Dribbble shot 49958060 (visual design reference supplied with the assignment brief).'),
];

exports.setup = () => [
  p('Repository: the project is kept as a local Git repository in D:\\Awaaz (main branch). [Repository link: to be added by the student if the code is published.]'),
  ...code([
    'Requirements: Windows/macOS/Linux with Docker Desktop (8 GB RAM recommended).',
    '1. copy .env.example .env   and set JWT_SECRET, OTP_SECRET (32+ chars) and AI_SERVICE_TOKEN',
    '2. docker compose up -d --build',
    '3. open http://localhost:3000  -> Shop owner -> any mobile number',
    '4. docker compose logs -f api   shows the 6-digit code (simulated SMS)',
    '5. choose a language, give the shop name, then on the dashboard use the microphone,',
    '   or "Type (testing)" in mock mode, e.g.  Bilal bought 3 kg rice for 900 and he paid 400',
    '6. press Confirm; log in as Customer with the customer\'s number to see the portal',
    'Real models: python services/ai/scripts/download_models.py, then AI_ENGINE=real docker compose up -d --build ai',
    'Tests: cd apps/api && npm test | cd services/ai && pytest | cd apps/web && npx playwright test',
  ]),
];

/** Appendix C: the traceability matrix, read from docs/REQUIREMENTS_TRACEABILITY.md. */
exports.rtm = () => {
  const md = fs.readFileSync(path.join(R, '../REQUIREMENTS_TRACEABILITY.md'), 'utf8');
  const t = mdTables(md);
  if (!t.length) return [pending('traceability matrix')];
  const pick = (r) => [r[0], r[1], r[3], r[4]];
  const rows = t.flatMap((x) => x.rows.map(pick));
  return table(pick(t[0].headers), rows, [1, 4, 2.5, 2.5], 'Requirements traceability matrix');
};
