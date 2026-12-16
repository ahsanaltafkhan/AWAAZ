# Awaaz Business

Voice-first bookkeeping for small shops in Pakistan. The owner speaks a command in Urdu, Punjabi,
Pashto, Balochi or Sindhi, the system turns it into strict, validated actions, the owner confirms
on screen, and the bill, payment or stock change is recorded. Customers see their bills, payments
and reminders in a portal with live notifications.

CSC337 Advanced Web Technologies semester project, COMSATS University Islamabad.
The full report is `docs/report/Awaaz_AWT_Project_Report.docx`.

## Architecture in one paragraph

`apps/web` (Next.js, React, TypeScript, Tailwind, TanStack Query) talks to `apps/api` (Node 22,
Express 5, Socket.IO, Mongoose) over REST and a WebSocket. The API is a modular monolith: it owns
authentication (phone + OTP, JWT), tenant isolation, validation, business rules and execution.
Voice commands flow through Kafka (`voice.command.received` → pipeline worker → `command.interpreted`
→ owner confirms → `command.confirmed` → executor → `domain.events` → notification, audit, cache and
realtime consumers; failures go to `awaaz.dlq`). `services/ai` (Python FastAPI) only does speech-to-text,
translation and intent extraction; it never touches the database. MongoDB (replica set, for
transactions) stores the data, Redis caches the dashboard tiles.

## Quick start (Docker, one command)

Requirements: Docker Desktop.

```powershell
copy .env.example .env      # then put random 32+ character values in JWT_SECRET, OTP_SECRET, AI_SERVICE_TOKEN
docker compose up -d --build
```

Open http://localhost:3000.

* Log in as **دکاندار (Shop owner)** with any mobile number. SMS is simulated: the 6-digit code is
  printed in the API log: `docker compose logs -f api`.
* The AI service starts in **mock mode** (no models, no GPU, no internet). Use **Type (testing)** on
  the dashboard and write a command in English, for example:
  * `New customer Bilal 03211234567`
  * `Bilal bought 3 kg rice for 900 and he paid 400`
  * `How much money is pending?`
  * `Give Bilal 100 rupees discount`
* Press **ٹھیک ہے (Confirm)**. Nothing changes before confirmation.
* Log in as **گاہک (Customer)** with the customer's phone number to see the portal and live notifications.

Real models (about 6 GB RAM, CPU, models downloaded once to `.cache/huggingface`):

```powershell
services\ai\.venv\Scripts\python.exe services\ai\scripts\download_models.py
$env:AI_ENGINE='real'; docker compose up -d --build ai
```


## Real speech (microphone)

By default the AI service runs in mock mode (typed commands only). To use the microphone with the real
models (MMS speech-to-text, NLLB translation, Qwen intent), run:

```powershell
powershell -ExecutionPolicy Bypass -File D:\Awaaz\scripts\start-speech.ps1
```

It starts MongoDB, Redis and Kafka, then the AI service on Windows in a separate window (port 8100), then the
API and website pointed at it. The script is safe to run again: it never starts a second copy of the models.
Low-memory mode: speech-to-text uses 8-bit weights and translation bfloat16, so the AI fits in about 7 GB next
to Docker. (Plain bfloat16 speech-to-text was about 20x slower on this laptop's CPU, which has no native
bfloat16.) Close other heavy programs first. Loading takes 2-3 minutes; a spoken command then takes about 15 s.
To go back to mock mode: close the AI window and run `docker compose up -d`.

## Development without Docker for the apps

```powershell
docker compose up -d mongo redis kafka
cd apps\api; npm install; npm run dev          # http://localhost:4000
services\ai\run.ps1 -Mock                      # or services\ai\run.ps1 for real models
cd apps\web; npm install; npm run dev          # http://localhost:3000
```

## Tests

```powershell
cd apps\api; npm test                          # Vitest + Supertest (unit, API, tenant isolation, Kafka, Redis, Socket.IO)
cd services\ai; .venv\Scripts\python.exe -m pytest
cd apps\web; npx playwright test               # end to end, needs the stack running
```

Evidence (JUnit files, evaluation tables, ZAP reports, screenshots) is in `docs/report/`.

## Layout

| Path | What |
|---|---|
| `apps/api` | REST API, Socket.IO, Kafka producers/consumers, business modules |
| `apps/web` | Owner app (voice-first, native script, RTL) and customer portal |
| `services/ai` | FastAPI: speech-to-text (MMS), translation (NLLB / Marian), intent (Qwen2.5-1.5B) |
| `packages/contracts` | Intent JSON schema generated from the action catalogue |
| `docs` | Report, diagrams, design system, storage notes, development log, traceability matrix |

## Licences of the AI models

facebook/mms-1b-all and facebook/nllb-200-distilled-600M are CC-BY-NC-4.0 (non-commercial use only,
which this academic project is). Qwen/Qwen2.5-1.5B-Instruct and shehzadkhalid04/balochi-english-v2
are Apache-2.0. Exact revisions are pinned in `services/ai/models_lock.json`.
