# Kiryana shop app (copied from Awaaz Business)

A web app for **one kiryana shop**: selling, khata, online orders, items and closing the day. The owner works by voice or
with buttons, in **Urdu, Punjabi, Pashto, Sindhi, Saraiki or English**. Money and stock change only after the owner says or presses
yes. Customers log in with their phone number to see their khata, order from the shop and write to it.

CSC337 Advanced Web Technologies, semester project.

## Run it

You need **Docker Desktop** and about 4 GB of free memory. No graphics card is needed.

1. Open PowerShell in this folder and create the settings file. Paste a free
   [Gemini key](https://aistudio.google.com/apikey) when asked, or press Enter for mock mode.
   ```powershell
   powershell -ExecutionPolicy Bypass -File setup.ps1
   ```
2. Start Docker Desktop, then start everything. The first time takes 5 to 10 minutes.
   ```powershell
   docker compose up -d --build
   ```
3. Open **http://localhost:3000**, choose دکاندار (owner) and enter any mobile number, for example `03001234567`.
4. The login code is not sent by SMS. It is printed in the API log:
   ```powershell
   docker compose logs api | Select-String "DEV OTP"
   ```

To switch between Gemini and mock mode, change `AI_PROVIDER` in `.env` and run `docker compose up -d` again.

### Try these (speak them, or in mock mode press the small keyboard beside the microphone and type them)

| Sentence | What happens |
|---|---|
| نیا گاہک احمد 03211234567 | New customer |
| دو کلو آلو، ایک چائے، چھ انڈے | Puts the items on the open bill (they must be in the shop's items) |
| احمد کے کھاتے میں لکھ دو | Writes the open bill in Ahmed's khata, after a yes |
| آلو اب نوے روپے کلو ہے | New price |
| گلے سے پانچ سو روپے بجلی کے بل کے لیے نکالے | Cash taken out of the drawer |
| آج کس سے پیسے لینے ہیں؟ | Who to collect from today |
| گلے میں سترہ ہزار ایک سو دس روپے ہیں | Closes the day and shows the difference |

To see the customer's side, open a private window, choose گاہک (customer) and log in with `03211234567`. Mock mode
knows these sentences in all six languages: `api/src/modules/voice/mockSentences.json`.

## How it works

One Node.js server (a **modular monolith**) and a Next.js web app.

```
api/src/
  modules/   auth  businesses  customers  products  bills  invoices  payments  khata  orders  cash  reminders  reports
             chat        messages and cards between a shop and its customers
             voice       the voice pipeline (below)
             portal      what a customer may see
             tenancy     the plugin that keeps shops apart
             audit       a record of every event
             events      which Kafka group handles which topic
  platform/  shared parts: Kafka, Redis, Socket.IO, MongoDB, logs, metrics, security
web/src/     app/ (pages)  components/ (chat, voice sheet)  lib/ (API, recorder, words in six languages)
```

A voice command goes through four stages, then waits:

1. **Speech to text** (Gemini) in the owner's language.
2. **Translation** to English (Gemini).
3. **Understanding** (Gemini): one or more actions from our catalogue, as JSON.
4. **Checking** (our code): `voice/catalogue.ts` accepts only known actions with valid values; `voice/resolver.ts` finds
   the customer and asks when something is missing or unclear.

Only after **Confirm** does `voice/executor.ts` run the actions, using the same functions as the REST API.

## Tests

```powershell
docker compose up -d mongo redis kafka
cd api; npm install; npm run typecheck; npm test      # unit, API, tenant isolation, Kafka
cd ..; docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --wait   # mock mode, with its own database
cd web; npm install; npx playwright install chromium; npx playwright test --workers 1
cd ..; docker compose up -d                           # back to the real shop
```

The app allows 30 login requests in 10 minutes. After several browser test runs in a row, wait or restart the API.
`web/e2e/demo.ts` fills the test database with demo data and takes the pictures. It never runs by itself.

`npm run evaluate` (in `api`) measures real recordings per language: see `api/scripts/evaluate.ts`.

## Privacy

A recording is deleted as soon as it has been turned into text. In Gemini mode it is sent to Google, and on the free
tier Google may use it to improve its products, so do not use real customer data. Mock mode sends nothing.

## Put it online

See [docs/HOSTING.md](docs/HOSTING.md): one Ubuntu server, one script, HTTPS and a demo login.
