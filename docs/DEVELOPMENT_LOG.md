# Development Log — Awaaz Business

Newest entries at the bottom. Each entry: date, phase, what was done, decisions, problems.

## 2026-12-16 — Phase 1: Environment and setup

* Read the assignment (`docs/report/references/AWT_Semester_Project_Description.pdf`, 5 pages, 50 marks).
* Audited the machine; results in `docs/STORAGE_CONFIGURATION.md`.
  * C: has 6.46 GB free (more than the < 500 MB expected, but still tight); D: has 124 GB.
  * Docker is not installed. An 84 GB leftover folder `D:\docker data\DockerDesktopVMM` exists and is left untouched.
  * No CUDA GPU, so all AI models run on the CPU.
* Downloaded the Dribbble design reference to `docs/design/dribbble_reference.png` (3200×2400) and analysed it (see `docs/design/DESIGN_SYSTEM.md`).
* Created the folder structure under `D:\Awaaz`.
* Set user environment variables `PIP_CACHE_DIR`, `HF_HOME`, `TORCH_HOME` and `PLAYWRIGHT_BROWSERS_PATH` to folders under `D:\Awaaz\.cache`. npm cache was already `D:\npm-cache`.
* **Decision (user):** install Docker Desktop with the program on `D:\Programs\Docker` and the disk image on `D:\docker data`. The user runs the installer because it needs UAC approval.
* Wrote `docs/ARCHITECTURE.md` (modules, tenancy, collections and indexes, voice lifecycle, Kafka topics and groups, Redis keys, Socket.IO rooms, candidate AI models, action catalogue, REST contract) and `docs/REQUIREMENTS_TRACEABILITY.md` (every assignment item has an ID).
* Model research: NLLB-200 covers Urdu, Pashto and Sindhi. Support for Balochi and Saraiki in MMS/NLLB was **not confirmed** by search, so it will be tested programmatically in Phase 5 before any claim.
* Report pipeline: `docs/report/build/build_report.js` (npm `docx` 9) generates `Awaaz_AWT_Project_Report.docx`. Microsoft Word (COM) then updates the TOC and exports a PDF preview. Missing figures and sections render as orange `[PENDING …]` markers, never fake content. First build: 15 A4 pages.
* Tooling venv `D:\Awaaz\.tools\venv` (PyMuPDF) for rendering PDF pages to PNG.

## 2026-12-16 — Docker and infrastructure
* User installed Docker Desktop 29.10.1 (engine Docker VMM) with the disk image on `D:\docker image`. Program files went to C: (3.22 GB) — recorded in STORAGE_CONFIGURATION.md.
* `docker-compose.yml` at the project root: MongoDB 8.0 (single-node replica set `rs0`, for transactions), Redis 7.4 (no persistence, 128 MB LRU), Apache Kafka 3.9.1 (KRaft, no ZooKeeper; listeners `kafka:9092` for containers and `localhost:29092` for host processes; auto-create topics off). All three healthy after ~40 s; evidence in `docs/report/test_evidence/phase1_infra_up.txt`.
* Mongo connection strings use `directConnection=true` because the replica-set member is advertised as `localhost:27017`.

## 2026-12-16 — Phase 2: diagrams
* Portable draw.io desktop v32.8.8 (official jgraph release, signed by draw.io Ltd) unpacked to `D:\Awaaz\.tools\drawio` — nothing installed on C:.
* `docs/report/architecture_diagrams/gen_diagrams.py` generates 8 editable `.drawio` files (component, frontend/backend, voice pipeline, voice sequence, Kafka flow, data model, multi-tenant auth, deployment); `export.ps1` renders PNG (2×) + SVG. Several layouts were corrected after visual review (edges crossing boxes, clipped entity fields).
* The diagrams show the **designed** system; they will be re-checked against the implementation in Phase 9.
* `docs/report/build/render.ps1` = build docx → Word updates TOC/fields → PDF preview. Report now 17 pages with Figures 1–8.

## 2026-12-16 — Phase 3: backend foundation
* New Git repository at `D:\Awaaz` (branch `main`, nothing committed yet); `.gitignore` excludes `.env`, caches, tooling, node_modules.
* `apps/api`: Express 5 + TypeScript 7 + Mongoose 8 + zod 3 + pino. Node modules on D:. esbuild's postinstall script left blocked (not needed: its binary ships as a platform package).
* Platform: env config validated at start-up (refuses to start without 32-char secrets), AsyncLocalStorage request context, request id (`X-Request-Id`), structured logs with phone redaction/masking, single error shape, helmet (strict CSP, `useDefaults:false`), CORS allow-list, per-IP and per-phone rate limits (Redis with in-memory fallback), `/health` and `/ready`.
* Tenancy: `tenantPlugin` (query/update/delete/count/aggregate filter, stamp on validate, fail closed, cross-tenant filter/update refused, bulkWrite and estimatedDocumentCount refused, customer scope by verified phone).
  * Bug found by tests: Mongoose validates `required` before `pre('save')`, so stamping moved to `pre('validate')`.
  * Pitfall documented: a Mongoose query created inside a tenant context but awaited outside it fails closed (lazy execution) — services must await inside the request.
* Decision: Mongoose `sanitizeFilter` not used (it would break service-built `$regex`/`$in`); injection prevented by zod (primitives only) + Express 5 simple query parser; covered by a test.
* Auth: HMAC-hashed 6-digit OTP (5 min, 5 attempts, single use, 3 per phone/10 min), `OtpSender` interface (console/memory/SMS placeholder), HS256 JWT with pinned algorithm/iss/aud, opaque rotating refresh tokens with reuse detection, RBAC middleware, onboarding (language then name).
* Customers module (model/service/routes) added early to exercise isolation over real routes; data model has no `balanceDue` (dues are computed from invoices) — diagram to be updated in Phase 9.
* Tests: 52/52 passing (unit 24, API 28) incl. 7 tenant-isolation checks. Manual smoke test against the running server: OTP printed to console masked, login, `/me`. Evidence in `docs/report/test_evidence/`.
* Report: sections 4.1, 5.1–5.3 and 6.5 written from the implemented code; test table read from JUnit XML. Fixed a report build fault (a `code()` block array was nested; the body is now flattened). 20 pages.

## 2026-12-16 — Phase 4: business features
* Modules: suppliers, products + inventory transactions, invoices, payments, purchases, expenses, reminders, reports, dashboard. Logic in services (plain inputs) so the voice executor (Phase 5) reuses it.
* Rules: whole-rupee integers; per-business atomic invoice counter (INV-000001); invoice + stock + counter in one MongoDB transaction (verified rollback); conditional `$inc` prevents overselling; payments allocated FIFO with OVERPAYMENT/NO_DUES refusals; discount on "last bill" capped by balance; unknown price → 422 PRICE_REQUIRED (voice layer will ask); reminders only when something is due, simulated in-app.
* Reports: daily sales, pending dues ($facet for top list + total), best customers (today/week/month/all), inventory (low stock, stock value), daily summary, dashboard summary. Days are Pakistan days (UTC+5).
* Domain events published through a pluggable publisher (in-memory now; Kafka in Phase 6; best-effort so REST keeps working without a broker).
* Invoice list is one aggregation with a tenant-matched `$lookup`; a test captures DB commands and asserts exactly `invoices.aggregate` (no N+1).
* Index review: `{tenantId,status,balance}` replaced by `{tenantId,balance}` (dues query has no status) and `{tenantId,status,date}`. `scripts/explain.ts` seeds 20,000 invoices/20 tenants and compares COLLSCAN vs index for 6 queries → `performance_evidence/explain.{json,md}`.
* Tests: 88/88 (added catalogue 9, sales 24, isolation checks 8–10). Report: 4.6, 4.7 and 6.2 written; 24 pages.
