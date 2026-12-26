import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import type { Page } from '@playwright/test';

// SMS is simulated: the API prints each OTP to its console. Under Docker Compose that console is the
// container log (`docker compose logs api`); with `npm run dev` it can be a file (E2E_OTP_LOG).
const LOG = process.env.E2E_OTP_LOG;
const CONTAINER = process.env.E2E_API_CONTAINER ?? 'kiryana-api-1';
export const SHOTS = path.resolve(__dirname, '../../docs/report/screenshots');

const apiConsole = () => (LOG ? fs.readFileSync(LOG, 'utf8') : execSync(`docker logs --since 5m ${CONTAINER}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));

export async function readOtp(phoneTail: string, seen: Set<string>): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const m = [...apiConsole().matchAll(/\[DEV OTP\] \S*?(\d{3}) -> (\d{6})/g)].filter((x) => x[1] === phoneTail && !seen.has(x[2])).pop();
    if (m) return m[2];
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('OTP not found in the API console');
}
const usedCodes = new Set<string>();

export async function login(page: Page, role: 'owner' | 'customer', phone: string, language: 'ur' | 'en' = 'ur') {
  const en = language === 'en';   // the page must already be in English
  await page.goto(`/login/${role}`);
  await page.getByPlaceholder('03XX XXXXXXX').fill(phone);
  await page.getByRole('button', { name: en ? 'Send code' : 'کوڈ بھیجیں' }).click();
  const code = await readOtp(phone.slice(-3), usedCodes);
  usedCodes.add(code);
  await page.locator('input[autocomplete="one-time-code"]').fill(code);
  await page.getByRole('button', { name: en ? 'Continue' : 'آگے چلیں' }).click();
}

/** A direct API call as the person logged in on this page: to prepare data, or to check amounts. */
export async function call<T = any>(page: Page, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, data?: object): Promise<T> {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('kiryana.session')!).accessToken);
  const r = await page.request.fetch(`${process.env.E2E_API_URL ?? 'http://localhost:4000'}/api/v1${url}`, { method, data, headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok()) throw new Error(`${method} ${url}: ${r.status()} ${await r.text()}`);
  return r.json();
}

export const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
