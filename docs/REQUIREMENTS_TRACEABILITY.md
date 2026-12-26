# Where each requirement is met

"TO DO" marks what still needs your computer, your voice or your confirmation.

| ID | Requirement | Where | Checked by |
|---|---|---|---|
| G-1 | New repository, individual work | Student to confirm |  |
| G-2 | Owner never types or reads English | web/src/app/owner, lib/i18n.ts | e2e test |
| G-3 | At least 5 of 6 languages | ur, pa, ps, sd, skr, en | ai.test.ts (mock); real recordings TO DO |
| T1-1 | Recording, one large button, size and time limits | web lib/recorder.ts, voice/audio.ts | voice.test.ts |
| T1-2 | Four stages: speech, translation, intent, validation | voice/pipeline.ts, geminiClient.ts, catalogue.ts | ai.test.ts, catalogue.test.ts |
| T1-3 | Free tools only | Gemini free tier | Real key test TO DO |
| T1-4 | Mock mode with typed text | voice/mockClient.ts | ai.test.ts, e2e test |
| T1-5 | Own action catalogue with JSON Schema | voice/catalogue.ts, docs/action-catalogue.json (23 types) | voice.test.ts runs every action |
| T1-6 | Several actions, corrections, questions, unrelated requests | voice/resolver.ts, geminiClient.ts prompt | voice.test.ts |
| T1-7 | Model output never runs directly | catalogue.ts, PendingAction, executor.ts | voice.test.ts |
| T1-8 | Unclear audio and missing details: ask | pipeline.ts, resolver.ts | voice.test.ts |
| T1-9 | 10 recordings per language, 3 of them new | api/scripts/evaluate.ts | TO DO: recordings |
| T2-1 | Every action end to end in MongoDB | api/src/modules | voice.test.ts, sales.test.ts, chat.test.ts |
| T2-2 | Confirmation screen; pending actions expire | web components/command.tsx, voice.routes.ts | voice.test.ts, e2e test, screenshot 04 |
| T2-3 | Bills: number per shop, items, total, status | invoices, payments | sales.test.ts |
| T2-4 | Unknown or unclear customer | voice/resolver.ts | voice.test.ts |
| T2-5 | Customer sees bills, payments and reminders, live | chat/chat.module.ts, portal, web/src/app/portal | chat.test.ts, realtime.test.ts, screenshot 06 |
| T2-6 | One main screen, big microphone, history, summary, phone size | web/src/app/owner | e2e test, screenshots 05, 07, 08 |
| T3-1 | Phone login with 6-digit code; first setup | auth, web/src/app/onboarding | auth.test.ts, screenshot 02 |
| T3-2 | JWT access and refresh tokens, roles | auth | auth.test.ts |
| T3-3 | Tenant key in one place, fail closed | tenancy/tenantPlugin.ts | tenantPlugin.test.ts, tenantIsolation.test.ts (10 checks) |
| T3-4 | Headers, CORS, rate limits, masked logs | platform/security.ts, logger.ts | security.test.ts |
| T3-5 | OWASP ZAP before and after | docs/report/security_evidence (16 Dec, earlier version) | TO DO: scan again |
| T3-6 | Audio deleted after use | voice/pipeline.ts | voice.test.ts |
| T4-1 | Kafka event flow | events/consumers.ts | events.test.ts |
| T4-2 | 4 topics, tenant key, 3 groups, no duplicates, dead letters | platform/bus.ts, kafka.ts (5 topics, 6 groups) | events.test.ts; kafka.test.ts needs a broker |
| T4-3 | Kafka down: only voice stops | voice.routes.ts | events.test.ts |
| T4-4 | Redis cache with hit and miss times | reports/dashboardCache.ts | cache.test.ts, redis_cache.md |
| T4-5 | Indexes with EXPLAIN, no N+1 | api/scripts/explain.ts, listInvoices | explain.md, sales.test.ts |
| T4-6 | Socket.IO rooms per shop and customer | platform/realtime.ts | realtime.test.ts |
| T5-1 | Unit, API and isolation tests | api/tests | 202 passed (22 Dec) |
| T5-2 | Playwright test | web/e2e | 1 passed (22 Dec) |
| T5-3 | JSON logs with request id | platform/logger.ts | security.test.ts |
| T5-4 | Metrics, CI, one-command start | platform/metrics.ts, .github/workflows/ci.yml, docker-compose.yml | TO DO: check on your computer |
| T6-1 | Report | docs/report | Fill the marked places |
