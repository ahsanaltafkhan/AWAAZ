# Requirements Traceability Matrix

Source: CSC337 AWT Semester Project description (5 pages). Status values: Not started / Designed / Implemented / Tested / Done (= implemented + tested + evidence + report).
A row is "Done" only when the code, a passing test and the screenshot/evidence all exist.

| ID | Requirement (assignment) | Module | Impl. | Test | Evidence | Report § |
|---|---|---|---|---|---|---|
| G-1 | New, empty repository; individual work | repo | Implemented (git init 2026-12-16, no commits yet) | – | – | App. A |
| G-2 | Web app; owner never types/reads English | web (owner) | Designed | – | – | 4 |
| G-3 | ≥ 5 of 6 languages end to end (ur, pa, ps, bal, sd, skr) | ai, web | Designed | – | – | 3.5 |
| T1-1 | Browser recording, one large mic button, upload; size + duration limits | web MicButton, api voice | Designed | – | – | 4.3 |
| T1-2a | Stage a: speech-to-text in owner's language | ai /stt | Designed | – | – | 3.1 |
| T1-2b | Stage b: translation to English | ai /translate | Designed | – | – | 3.1 |
| T1-2c | Stage c: intent → one or more structured actions (JSON) | ai /interpret | Designed | – | – | 3.1 |
| T1-2d | Stage d: strict JSON-schema validation | api actions (Ajv) | Designed | – | – | 3.2 |
| T1-3 | Free/open-source only; name, version, licence, justification recorded | ai, report | Designed | – | – | 3.4 |
| T1-4 | Mock/fallback mode (text injection) | ai mock, api /voice/commands/text | Designed | – | – | 3.6 |
| T1-5 | Own action catalogue with parameters + JSON schema, documented | api actions | Designed | – | – | 3.3 |
| T1-6 | Open-ended speech: paraphrase, multi-action, corrections, questions, unrelated/impossible | ai, api resolve | Designed | – | – | 3.2 |
| T1-7 | Never execute model output directly; catalogue + schema + confirm; honest "cannot do yet" + log | api actions/executor | Designed | – | – | 3.2 |
| T1-8 | Failure cases: unclear audio, low confidence, unsupported, missing details → ask | api voice | Designed | – | – | 3.2 |
| T1-9 | Evaluation: ≥ 10 recorded commands per language, ≥ 3 novel; per-language table + failure discussion | ai eval | Not started | – | – | 3.5 |
| T2-1 | Every catalogue action end to end, stored in MongoDB | api modules | Business services + REST done for all planned actions; voice path (catalogue → executor) Ph 5 | Pass — catalogue.test.ts (9), sales.test.ts (24) | test_evidence/phase4_api_tests.txt | 4.6, 4.7 |
| T2-2 | Confirmation screen: transcript, summary with icons + numbers, Confirm/Cancel; nothing runs before confirm; pending actions expire | web ConfirmationSheet, api pendingActions | Designed | – | – | 4.4 |
| T2-3 | Invoice: per-business unique number, line items, total, date, status unpaid/partly/paid; payment updates status | api invoices, payments | Implemented | Pass — sales.test.ts (numbering per tenant, transitions, FIFO, overpayment) | test_evidence/phase4_api_tests.txt | 4.6 |
| T2-4 | Unknown/ambiguous customer → choose or add | api resolve, web ChoiceList | Designed | – | – | 4.4 |
| T2-5 | Customer login by phone; invoices, payments, reminders from the businesses; real-time notifications (simulated) | web portal, api portal, notify | Designed | – | – | 4.6 |
| T2-6 | Owner UI: one main screen, big mic, history with status, today's summary, icons + native labels, works on phone | web owner | Designed | – | – | 4.2 |
| T3-1 | Phone-only OTP: 6 digits, expiry, hashed, limited attempts, rate limited, console in dev, delivery interface; new phone → new business; onboarding: language in own script + spoken business name | api auth, businesses | Implemented (API); spoken-name capture + UI pending (Ph 5/7) | Pass — auth.test.ts (14) | test_evidence/phase3_api_tests.txt, logs/phase3_server_smoke.log; screenshots pending | 5.1 |
| T3-2 | JWT access + refresh; RBAC owner/customer | api auth | Implemented | Pass — auth.test.ts | test_evidence/phase3_api_tests.txt | 5.1 |
| T3-3 | Shared DB + tenant key; enforced in one place; fail closed; per-tenant uniqueness; tenant from token only; carried in Kafka + Socket rooms | api tenancy | Implemented (HTTP + plugin); Kafka/Socket parts Ph 6 | Pass — tenantPlugin.test.ts (12), tenantIsolation.test.ts (7) | test_evidence/phase3_api_tests.txt | 5.2 |
| T3-4 | Hardening: headers, CORS, rate limit, validation, audio restrictions, env secrets, masked phones in logs | api platform | Implemented except audio limits (Ph 5) | Pass — security.test.ts (7) | test_evidence/phase3_api_tests.txt | 5.3 |
| T3-5 | OWASP ZAP baseline before/after; fix or justify each finding | security | Not started | – | – | 5.5 |
| T3-6 | Audio-retention policy stated and implemented | api voice | Designed | – | – | 5.6 |
| T4-1 | Kafka flow: voice.command.received → command.interpreted → command.confirmed → domain events → notification + audit consumers | api workers | Designed | – | – | 2.4 |
| T4-2 | ≥ 4 topics, tenant id key, ≥ 3 consumer groups, idempotent by event id, DLQ + retry | api platform/kafka | Designed | – | – | 2.4 |
| T4-3 | Kafka down → only voice fails with a clear message | api voice | Designed | – | – | 6.4 |
| T4-4 | Redis dashboard cache, tenant keys, event invalidation, Mongo fallback, HIT vs MISS timings | api reports | Designed | – | – | 6.1 |
| T4-5 | Mongo indexes with EXPLAIN; no N+1 in invoice list | api models, scripts/explain.ts | Implemented | Pass — N+1 test counts 1 command | performance_evidence/explain.md, explain.json | 6.2, 4.6 |
| T4-6 | Socket.IO tenant rooms: command status (listening, understanding, ready to confirm, done) + customer notifications | api realtime, web | Designed | – | – | 4.7 |
| T5-1 | Unit tests (intent validation, tenant plugin); Supertest for auth + every action; tenant-isolation script ≥ 5 checks | api tests | Partial: tenant plugin, auth, all business endpoints, isolation (10 checks); intent validation Ph 5 | 88/88 pass | test_evidence/api-junit.xml | 6.5 |
| T5-2 | Playwright E2E: login, mock-audio command, confirm, see invoice | tests/e2e | Not started | – | – | 6.5 |
| T5-3 | Structured logs; request id across API and Kafka; no personal data | api platform/logger | Implemented for HTTP; Kafka propagation Ph 6 | Pass — security.test.ts (request id) | logs/phase3_server_smoke.log | 7.1 |
| T5-X | Marking scheme also names: metrics, CI, one-command start | infra, .github | Designed | – | – | 7 |
| T6-1 | Report: A4, title page, TOC, numbered headings, captions, page numbers, references, 25–40 pages, required structure 1–8 | docs/report | In progress | – | – | all |
