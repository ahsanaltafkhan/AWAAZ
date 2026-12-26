// Demo shop for screenshots. It never runs by itself:   npm run demo
// It only works while the app runs with docker-compose.test.yml (mock AI, separate database kiryana_demo).
import { chromium, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { call, login } from './helpers';

export const OUT = path.resolve(__dirname, '../../docs/report/screenshots/app');
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));

const ITEMS: [name: string, unit: string, price: number, stock: number][] = [
  ['آلو', 'kg', 80, 42], ['پیاز', 'kg', 120, 30], ['ٹماٹر', 'kg', 150, 18], ['چائے پتی', 'packet', 400, 4], ['دودھ', 'litre', 220, 12], ['انڈے', 'piece', 30, 96],
  ['ڈبل روٹی', 'piece', 180, 0], ['چاول', 'kg', 320, 55], ['آٹا', 'kg', 140, 80], ['لوبیا', 'kg', 360, 9], ['تیل', 'litre', 560, 153], ['نمک', 'packet', 60, 25],
  ['مرچ', 'packet', 150, 14], ['صابن', 'piece', 120, 20], ['بسکٹ', 'packet', 50, 40],
];

export async function demoShop(page: Page) {
  await login(page, 'owner', `0300${rnd()}`);
  await page.waitForURL(/onboarding/);
  if (!(await call(page, 'GET', '/me')).typing) throw new Error('This is the real shop. Start the demo app first (docker-compose.test.yml).');
  await call(page, 'PUT', '/business/language', { language: 'ur' });
  await call(page, 'PUT', '/business/name', { name: 'المدینہ کریانہ' });
  const items: Record<string, string> = {}, customers: Record<string, string> = {}, phones: Record<string, string> = {};
  for (const [name, unit, price, stockQty] of ITEMS) items[name] = (await call(page, 'POST', '/products', { name, unit, price, ...(stockQty && { stockQty }) }))._id;
  await call(page, 'PATCH', `/products/${items['انڈے']}`, { expiry: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) });
  for (const name of ['احمد', 'ثنا', 'بلال', 'عمران']) { phones[name] = `0321${rnd()}`; customers[name] = (await call(page, 'POST', '/customers', { name, phone: phones[name] }))._id; }
  const sell = (who: string, ...lines: [string, number][]) => call(page, 'POST', '/invoices', { customerId: customers[who], items: lines.map(([n, qty]) => ({ productId: items[n], qty })) });
  // Six earlier days for the chart: sold and paid now, then moved back. The app itself can never change a date.
  for (const [ago, qty] of [[6, 25], [5, 36], [4, 22], [3, 27], [2, 24], [1, 16]] as const) {
    const bill = await sell('عمران', ['تیل', qty]);
    const paid = await call(page, 'POST', '/payments', { customerId: customers['عمران'], amount: bill.total });
    const js = `const at = new Date(Date.now() - ${ago} * 864e5);
      db.invoices.updateOne({ _id: ObjectId('${bill._id}') }, { $set: { date: at, createdAt: at } });
      db.payments.updateOne({ _id: ObjectId('${paid._id ?? paid.payment?._id}') }, { $set: { receivedAt: at, createdAt: at } });`;
    execFileSync('docker', ['exec', 'kiryana-mongo-1', 'mongosh', 'kiryana_demo', '--quiet', '--eval', js]);
  }
  await sell('احمد', ['آٹا', 10], ['چاول', 5]);
  await sell('احمد', ['دودھ', 2], ['انڈے', 12]);
  await sell('ثنا', ['صابن', 3], ['بسکٹ', 4]);
  await sell('بلال', ['آلو', 3]);
  await call(page, 'POST', '/payments', { customerId: customers['احمد'], amount: 1500 });
  await call(page, 'POST', '/payments', { customerId: customers['بلال'], amount: 240 });
  for (const [name, qty] of [['آلو', 2], ['چائے پتی', 1], ['انڈے', 6]] as const) await call(page, 'POST', '/bills/lines', { productId: items[name], qty });
  await call(page, 'PATCH', '/bills/open', { given: 1000 });
  const change = async (type: string, params: object) => { const c = await call(page, 'POST', '/voice/actions', { type, params }); await call(page, 'POST', `/voice/commands/${c.id}/confirm`, {}); };
  await change('cash.opening', { amount: 3000 });
  await change('cash.out', { amount: 500, reason: 'بجلی کا بل' });
  await call(page, 'PATCH', `/customers/${customers['ثنا']}`, { promiseDate: new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10) });
  const ahmed = customers['احمد'];
  await call(page, 'PATCH', `/customers/${ahmed}`, { promiseDate: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), address: 'گلی نمبر 5، ماڈل ٹاؤن', family: ['علی', 'امی'] });
  const [last] = (await call(page, 'GET', `/invoices?customerId=${ahmed}`)).items;
  await call(page, 'PATCH', `/invoices/${last._id}/taken-by`, { takenBy: 'علی' });
  await call(page, 'POST', `/chats/${customers['احمد']}/messages`, { text: 'السلام علیکم، آپ کا سامان تیار ہے' });
  return { items, customers, phones };
}

/** Three orders in different steps, sent from the customers' own pages. Returns Ahmed's page. */
export async function demoOrders(browser: Browser, owner: Page, { items, customers, phones }: Awaited<ReturnType<typeof demoShop>>) {
  const pages: Record<string, Page> = {};
  const order = async (who: string, deliver: 'home' | 'pickup', lines: [string, number][], address?: string) => {
    const page = pages[who] = await (await browser.newContext({ baseURL: 'http://localhost:3000', viewport: { width: 1440, height: 900 } })).newPage();
    await login(page, 'customer', phones[who]);
    await page.waitForURL(/portal/);
    const [shop] = (await call(page, 'GET', '/portal/shops')).items;
    return (await call(page, 'POST', `/portal/shops/${shop.id}/orders`, { key: `demo-${rnd()}`, deliver, pay: 'khata', ...(address && { address }), lines: lines.map(([n, qty]) => ({ productId: items[n], qty })) })).id;
  };
  const step = async (who: string, id: string, ...types: string[]) => {
    for (const [type, item] of types.map((x) => x.split(' '))) {
      const cmd = await call(owner, 'POST', '/voice/actions', { type, params: {}, customerId: customers[who], entryId: id, ...(item && { productId: items[item] }) });
      await call(owner, 'POST', `/voice/commands/${cmd.id}/confirm`, {});
      for (let i = 0; i < 40 && (await call(owner, 'GET', `/voice/commands/${cmd.id}`)).status === 'executing'; i++) await new Promise((r) => setTimeout(r, 250));
    }
  };
  await step('احمد', await order('احمد', 'home', [['آلو', 3], ['دودھ', 2], ['بسکٹ', 2]], 'گلی نمبر 5، ماڈل ٹاؤن'), 'order.accept', 'order.ready', 'order.onway');
  await step('بلال', await order('بلال', 'pickup', [['آٹا', 5], ['پیاز', 2]]), 'order.accept');
  const sana = await order('ثنا', 'home', [['انڈے', 12], ['ٹماٹر', 1], ['چاول', 2], ['دودھ', 1]], 'مکان 12، گلی 3');
  await step('ثنا', sana, 'order.finished دودھ');
  return pages['احمد'];
}

export async function pictures(page: Page, customerId: string) {
  for (const [name, url] of [['1-sale', '/owner/sale'], ['2-khata', `/owner/khata?customer=${customerId}`], ['4-orders', '/owner/orders'], ['5-items', '/owner/items'], ['6-today', '/owner/today']]) {
    await page.goto(url);
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  }
}

async function main() {
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const page = await (await browser.newContext({ baseURL: 'http://localhost:3000', viewport: { width: 1440, height: 900 } })).newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 200)); });
    const shop = await demoShop(page);
    const customer = await demoOrders(browser, page, shop);
    await pictures(page, shop.customers['احمد']);
    await customer.reload();
    for (const [name, times] of [['آلو', 2], ['انڈے', 1], ['چاول', 1]] as const) for (let i = 0; i < times; i++) await customer.getByRole('main').getByRole('button', { name: i ? `${name}: زیادہ` : `${name}: شامل کریں` }).click();
    await customer.evaluate(() => window.scrollTo(0, 0));
    await customer.screenshot({ path: path.join(OUT, '7-customer.png') });
    console.log('done');
  } finally { await browser.close(); }
}
if (require.main === module) void main().catch((e) => { console.error(e); process.exit(1); });
