import { expect, test, type Page } from '@playwright/test';
import { call, login } from './helpers';

// One day in the shop: sell for cash, sell on khata by voice, receive a payment, an order from its sending to its
// delivery, and closing the day. The amounts are checked after every step. A new shop on every run.
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));
const say = async (page: Page, text: string) => {
  const box = page.getByTestId('command-text');
  if (!(await box.isVisible())) await page.getByTitle('Type instead (testing)').click();
  await box.fill(text);
  await box.press('Enter');
};

test('one day in the shop', async ({ page, browser }) => {
  const phone = `0321${rnd()}`;
  await login(page, 'owner', `0300${rnd()}`);
  await expect(page).toHaveURL(/onboarding/);
  await call(page, 'PUT', '/business/language', { language: 'ur' });
  await call(page, 'PUT', '/business/name', { name: 'المدینہ کریانہ' });
  const items: Record<string, string> = {};
  for (const [name, unit, price, stockQty] of [['آلو', 'kg', 80, 40], ['چائے پتی', 'packet', 400, 10], ['انڈے', 'piece', 30, 60], ['دودھ', 'litre', 220, 9]] as const) items[name] = (await call(page, 'POST', '/products', { name, unit, price, stockQty }))._id;
  const ahmed = (await call(page, 'POST', '/customers', { name: 'احمد', phone }))._id;
  const day = async () => { const d = await call(page, 'GET', '/reports/today'); return { total: d.today.total, cash: d.today.cash, khata: d.today.khata, drawer: d.drawer.expected }; };
  const owes = async () => (await call(page, 'GET', `/customers/${ahmed}/ledger`)).due;
  const stock = async (name: string) => (await call(page, 'GET', `/products?q=${name}`)).items[0].stockQty;
  const yes = page.getByRole('button', { name: 'ہاں، کر دو' });
  const done = () => expect(page.getByRole('dialog')).toHaveCount(0);

  // 1. A cash sale: 2 kg potatoes, 1 tea, 6 eggs = 740.
  await page.goto('/owner/sale');
  const bill = page.getByRole('complementary', { name: 'بل' });
  await say(page, 'دو کلو آلو، ایک چائے، چھ انڈے');
  await expect(bill.getByText('740', { exact: true })).toBeVisible();
  await bill.getByRole('button', { name: 'نقد ملا' }).dblclick();
  await expect(bill.getByText('سامان دبائیں یا بولیں')).toBeVisible();
  expect(await day()).toEqual({ total: 740, cash: 740, khata: 0, drawer: 740 });

  // 2. The same items on Ahmed's khata.
  await say(page, 'دو کلو آلو، ایک چائے، چھ انڈے');
  await expect(bill.getByText('740', { exact: true })).toBeVisible();
  await say(page, 'احمد کے کھاتے میں لکھ دو');
  await expect(yes).toBeVisible();
  expect(await owes()).toBe(0);                                       // not before the yes
  await yes.dblclick();
  await expect.poll(owes).toBe(740);
  expect(await day()).toEqual({ total: 1480, cash: 740, khata: 740, drawer: 740 });
  expect(await stock('آلو')).toBe(36);

  // 3. He pays 500.
  await page.goto(`/owner/khata?customer=${ahmed}`);
  await page.getByRole('button', { name: 'پیسے ملے' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'رقم' }).fill('500');
  await page.getByRole('dialog').getByRole('button', { name: 'آگے چلیں' }).click();
  await yes.dblclick();
  await expect.poll(owes).toBe(240);
  expect(await day()).toEqual({ total: 1480, cash: 740, khata: 740, drawer: 1240 });

  // 4. He orders 3 kg potatoes and 1 litre milk, to pay in cash = 460.
  const customer = await (await browser.newContext()).newPage();
  await login(customer, 'customer', phone);
  await expect(customer.getByRole('main').getByText('240', { exact: true })).toBeVisible();
  const basket = customer.getByRole('complementary', { name: 'نیا آرڈر' });
  await customer.getByRole('button', { name: 'آلو: شامل کریں' }).click();
  for (let i = 0; i < 2; i++) await customer.getByRole('button', { name: 'آلو: زیادہ' }).click();
  await customer.getByRole('button', { name: 'دودھ: شامل کریں' }).click();
  await expect(basket.getByText('460', { exact: true })).toBeVisible();
  await basket.getByRole('button', { name: 'کھاتے میں' }).click();     // khata becomes cash
  await basket.getByRole('textbox', { name: 'پتہ' }).fill('مکان 12، گلی 3');
  await basket.getByRole('button', { name: 'آرڈر بھیجیں' }).click();
  await expect(basket.getByText('سامان دبائیں یا بولیں')).toBeVisible();
  expect(await day()).toEqual({ total: 1480, cash: 740, khata: 740, drawer: 1240 });

  // 5. Accept takes the stock; delivery writes a paid bill.
  await page.goto('/owner/orders');
  const total = page.getByRole('complementary', { name: 'کل' });
  for (const [press, after] of [['قبول کریں', 'تیار ہے'], ['تیار ہے', 'نکل گیا'], ['نکل گیا', 'پہنچ گیا']]) {
    await total.getByRole('button', { name: press, exact: true }).click();
    await yes.dblclick();
    await expect(total.getByRole('button', { name: after, exact: true })).toBeVisible();
    await done();
  }
  expect([await stock('آلو'), await stock('دودھ')]).toEqual([33, 8]);
  expect((await day()).total).toBe(1480);
  await total.getByRole('button', { name: 'پہنچ گیا', exact: true }).click();
  await yes.dblclick();
  await expect(customer.getByRole('main').getByText('ابھی کوئی آرڈر نہیں چل رہا')).toBeVisible();
  expect(await day()).toEqual({ total: 1940, cash: 1200, khata: 740, drawer: 1700 });
  expect([await owes(), await stock('آلو')]).toEqual([240, 33]);

  // 6. 100 is taken out by mistake and undone, 200 is taken out, and the drawer is counted: 1,490 instead of 1,500.
  await page.getByRole('link', { name: 'آج', exact: true }).click();
  const main = page.getByRole('main');
  await expect(main.getByText('1,940', { exact: true })).toBeVisible();
  for (const amount of ['100', '200']) {
    await main.getByRole('button', { name: 'پیسے نکالیں' }).click();
    await page.getByRole('dialog').getByRole('textbox', { name: 'رقم' }).fill(amount);
    await page.getByRole('dialog').getByRole('button', { name: 'آگے چلیں' }).click();
    await yes.click();
    await expect(main.getByText(amount, { exact: true })).toBeVisible();
    await done();
  }
  await main.getByRole('listitem').filter({ hasText: 'پیسے نکالے' }).filter({ hasText: '100' }).getByRole('button', { name: /واپس کریں/ }).click();
  await yes.dblclick();
  await expect.poll(async () => (await day()).drawer).toBe(1500);
  await main.getByRole('button', { name: 'حساب بند کریں' }).click();
  await page.getByRole('dialog').getByRole('textbox', { name: 'رقم' }).fill('1490');
  await page.getByRole('dialog').getByRole('button', { name: 'آگے چلیں' }).click();
  await expect(main.getByText('کم ہیں')).toBeVisible();
  await main.getByRole('button', { name: 'حساب بند کریں' }).click();
  await expect(page.getByRole('dialog').getByText('1,500 Rs')).toBeVisible();
  await yes.dblclick();
  await expect(main.getByText('آج کا حساب بند ہو گیا')).toBeVisible();
  expect((await call(page, 'GET', '/reports/today')).drawer).toMatchObject({ expected: 1500, counted: 1490, difference: -10 });
  expect((await call(page, 'GET', '/invoices')).items).toHaveLength(3);
  await customer.context().close();
});
