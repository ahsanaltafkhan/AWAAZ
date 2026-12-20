const { h2, p, table, code } = require('../lib');
const fs = require('fs');
const path = require('path');

// Versions are read from the installed packages, so the table always matches what actually runs.
function ver(pkg) {
  try {
    const dir = path.join(__dirname, '../../../../api/node_modules', pkg, 'package.json');
    return JSON.parse(fs.readFileSync(dir, 'utf8')).version;
  } catch { return 'n/a'; }
}

module.exports = () => [
  h2('Technology stack and repository structure'),
  p('The repository is a single Git repository (monorepo) with the web client, the API and the AI service side by side. The backend is a modular monolith: one Node.js code base whose modules each own their model, service and routes. Business logic lives in services so that REST routes and the voice-action executor call the same code.'),
  ...table(['Layer', 'Technology', 'Version (installed)'], [
    ['Runtime', 'Node.js (local dev) / node:22-alpine (containers)', process.version],
    ['HTTP framework', 'Express', ver('express')],
    ['Language', 'TypeScript', ver('typescript')],
    ['Database / ODM', 'MongoDB 8.0 / Mongoose', ver('mongoose')],
    ['Validation', 'zod', ver('zod')],
    ['Auth', 'jsonwebtoken', ver('jsonwebtoken')],
    ['Security', 'helmet / cors / express-rate-limit', `${ver('helmet')} / ${ver('cors')} / ${ver('express-rate-limit')}`],
    ['Cache', 'Redis 7.4 / ioredis', ver('ioredis')],
    ['Logging', 'pino / pino-http', `${ver('pino')} / ${ver('pino-http')}`],
    ['Tests', 'Vitest / Supertest', `${ver('vitest')} / ${ver('supertest')}`],
  ], [1.5, 3, 2], 'Backend technology stack'),
  ...code(`D:\\Awaaz
├── api/          Node.js API (Express 5, TypeScript)
│   ├── src/platform/   config, context (AsyncLocalStorage), logger, errors, security, redis, db, Kafka bus
│   ├── src/modules/    auth, tenancy, customers, invoices, voice, ... (one folder per module)
│   └── tests/          Vitest + Supertest
├── web/          Next.js owner app and customer portal (+ Playwright test in e2e/)
├── ai/           Python FastAPI service: speech-to-text, translation, intent
├── shared/       intent.schema.json (the JSON schema both api and ai use)
├── scripts/      start-speech.ps1 (start the app with real speech)
├── docs/         architecture, design system, report and evidence
└── docker-compose.yml`),
];
