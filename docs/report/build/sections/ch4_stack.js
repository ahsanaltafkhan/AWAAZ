const { h2, p, table, code } = require('../lib');
const fs = require('fs');
const path = require('path');

// Versions are read from the installed packages, so the table always matches what actually runs.
function ver(pkg) {
  try {
    const dir = path.join(__dirname, '../../../../apps/api/node_modules', pkg, 'package.json');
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
├── apps/api/src
│   ├── platform/      config, context (AsyncLocalStorage), logger, errors, security, redis, db, health
│   └── modules/       auth, tenancy, businesses, users, customers, ... (one folder per module)
├── apps/web           Next.js client (Phase 7)
├── services/ai        Python FastAPI AI service (Phase 5)
├── docs/              architecture, design system, report, evidence
└── docker-compose.yml`),
];
