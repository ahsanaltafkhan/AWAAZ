# Kiryana shop app (copied from Awaaz Business)

A business chat app that shop owners run by voice, in **Urdu, Punjabi, Pashto, Sindhi or Saraiki**. All chats are on
the left and the open chat is on the right. The owner presses one microphone and speaks. The app shows what it
understood, and nothing happens until the owner confirms. Bills, payments and reminders appear as cards in the
customer's chat. Customers log in with their phone number to see them and can reply.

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

### Try these (speak them, or press the small keyboard under the microphone and type them)

| Sentence | What happens |
|---|---|
| نیا گاہک احمد 03211234567 | New customer |
| احمد نے بارہ ہزار روپے کی سلائی مشین خریدی اور دو ہزار روپے ادا کیے | Bill and payment, one confirmation |
| احمد کو سلائی مشین کا بل بھیج دو | Asks for the price when it is not known |
| احمد کو بتا دو کہ آپ کی مشین تیار ہے | Chat message |
| احمد کو یاد دہانی بھیجو | Payment reminder |
| اس مہینے کس نے پیسے نہیں دیے | Answer from the database |
| آج موسم کیسا رہے گا | Refused: not about the shop |

To see the customer's side, open a private window, choose گاہک (customer) and log in with `03211234567`. Mock mode
knows these sentences in all five languages: `api/src/modules/voice/mockSentences.json`.

## How it works

One Node.js server (a **modular monolith**) and a Next.js web app.

```
api/src/
  modules/   auth  businesses  customers  products  invoices  payments  reminders  reports
             chat        messages and cards between a shop and its customers
             voice       the voice pipeline (below)
             portal      what a customer may see
             tenancy     the plugin that keeps shops apart
             audit       a record of every event
             events      which Kafka group handles which topic
  platform/  shared parts: Kafka, Redis, Socket.IO, MongoDB, logs, metrics, security
web/src/     app/ (pages)  components/ (chat, voice sheet)  lib/ (API, recorder, words in five languages)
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
cd ../web; npm install; npx playwright install chromium; npx playwright test   # whole story in a browser (app running, mock mode)
```

`npm run evaluate` (in `api`) measures real recordings per language: see `api/scripts/evaluate.ts`.

## Privacy

A recording is deleted as soon as it has been turned into text. In Gemini mode it is sent to Google, and on the free
tier Google may use it to improve its products, so do not use real customer data. Mock mode sends nothing.
