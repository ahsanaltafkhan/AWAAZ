import { expect, test } from '@playwright/test';
import { call, login } from './helpers';

// An order from the customer's page to the bill in the khata. The two pages stay open: each sees the other's changes live.
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));

test('orders: the customer sends one, the owner accepts and delivers it, and the bill is in the khata once', async ({ page, browser }) => {
  const phone = `0321${rnd()}`;
  await login(page, 'owner', `0300${rnd()}`);
  await expect(page).toHaveURL(/onboarding/);
  await call(page, 'PUT', '/business/language', { language: 'ur' });
  await call(page, 'PUT', '/business/name', { name: 'المدینہ کریانہ' });
  for (const [name, unit, price, stockQty] of [['آلو', 'kg', 80, 10], ['انڈے', 'piece', 30, 60], ['ڈبل روٹی', 'piece', 180, 5], ['دودھ', 'litre', 220, 9]]) await call(page, 'POST', '/products', { name, unit, price, stockQty });
  await call(page, 'POST', '/customers', { name: 'ثنا', phone });
  const stock = async (name: string) => (await call(page, 'GET', `/products?q=${name}`)).items[0].stockQty;
  await page.goto('/owner/orders');
  await expect(page.getByRole('main').getByText('ابھی کوئی آرڈر نہیں')).toBeVisible();

  // The customer says the order, adds milk with a button, and presses send twice.
  const customer = await (await browser.newContext()).newPage();
  await login(customer, 'customer', phone);
  const basket = customer.getByRole('complementary', { name: 'نیا آرڈر' });
  await customer.getByTitle('Type instead (testing)').click();
  await customer.getByTestId('command-text').fill('دو کلو آلو، چھ انڈے اور ایک ڈبل روٹی');
  await customer.getByTestId('command-text').press('Enter');
  await expect(basket.getByText('520', { exact: true })).toBeVisible();          // 160 + 180 + 180
  await customer.getByRole('button', { name: 'دودھ: شامل کریں' }).click();
  await expect(basket.getByText('740', { exact: true })).toBeVisible();
  await basket.getByRole('textbox', { name: 'پتہ' }).fill('مکان 12، گلی 3');
  await basket.getByRole('button', { name: 'آرڈر بھیجیں' }).dblclick();
  await expect(basket.getByText('سامان دبائیں یا بولیں')).toBeVisible();
  expect((await call(page, 'GET', '/orders')).items).toHaveLength(1);

  // It arrives live, and the navbar counts it.
  await expect(page.getByRole('link', { name: /آرڈر/ })).toHaveText(/1/);
  await expect(page.getByRole('main').getByText('مکان 12، گلی 3')).toBeVisible();
  expect(await stock('آلو')).toBe(10);                                            // nothing left the shelf yet

  // "Accept Sana's order, there is no milk", said once.
  await page.getByTitle('Type instead (testing)').click();
  await page.getByTestId('command-text').fill('ثنا کا آرڈر قبول ہے، دودھ نہیں ہے');
  await page.getByTestId('command-text').press('Enter');
  const yes = page.getByRole('button', { name: 'ہاں، کر دو' });
  await expect(yes).toBeVisible();
  await yes.click();
  await expect(customer.getByRole('main').getByText('آرڈر قبول ہو گیا')).toBeVisible();   // live
  await expect(page.getByRole('complementary', { name: 'کل' }).getByText('520', { exact: true })).toBeVisible();
  expect([await stock('آلو'), await stock('دودھ')]).toEqual([8, 9]);

  const press = async (name: string) => { await page.getByRole('complementary', { name: 'کل' }).getByRole('button', { name, exact: true }).click(); await yes.click(); };
  await press('تیار ہے');
  await expect(customer.getByRole('main').getByText('آرڈر تیار ہے')).toBeVisible();
  await press('نکل گیا');
  await expect(customer.getByRole('main').getByText('آرڈر راستے میں ہے')).toBeVisible();
  await press('پہنچ گیا');
  await expect(customer.getByRole('main').getByText('ابھی کوئی آرڈر نہیں چل رہا')).toBeVisible();
  await expect(customer.getByRole('main').getByText('520', { exact: true })).toBeVisible();   // now owed
  expect((await call(page, 'GET', '/invoices')).items).toMatchObject([{ total: 520, status: 'unpaid' }]);
  expect(await stock('آلو')).toBe(8);

  // Closed for a while: the customer cannot send. The last order comes back with one press.
  await page.getByRole('button', { name: 'آن لائن آرڈر بند کریں' }).click();
  await yes.click();
  await customer.getByRole('button', { name: 'پچھلا آرڈر دوبارہ' }).click();
  await expect(basket.getByRole('alert')).toHaveText('دکان ابھی آرڈر نہیں لے رہی');
  await expect(basket.getByRole('button', { name: 'آرڈر بھیجیں' })).toBeDisabled();
  await customer.context().close();
});
