import { expect, test } from '@playwright/test';
import { call, login } from './helpers';

// Selling at the counter with buttons and with (typed) voice sentences. A new shop on every run.
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));

test('counter: cash sale with change, a held bill, and a bill in the khata', async ({ page }) => {
  await login(page, 'owner', `0300${rnd()}`);
  await expect(page).toHaveURL(/onboarding/);
  await call(page, 'PUT', '/business/language', { language: 'ur' });
  await call(page, 'PUT', '/business/name', { name: 'المدینہ کریانہ' });
  for (const [name, unit, price, stockQty] of [['آلو', 'kg', 80, 10], ['چائے پتی', 'packet', 400, 3], ['انڈے', 'piece', 30, 60]]) await call(page, 'POST', '/products', { name, unit, price, stockQty });
  await call(page, 'POST', '/customers', { name: 'احمد' });
  await page.goto('/owner/sale');
  const main = page.getByRole('main'), bill = page.getByRole('complementary', { name: 'بل' });

  // Three quick taps are three; then the rest by voice onto the same bill.
  const potato = main.getByRole('button', { name: /آلو/ });
  await potato.click(); await potato.click(); await potato.click();
  await expect(bill.getByText('3 × 80')).toBeVisible();
  await bill.getByRole('button', { name: 'آلو: کم' }).click();
  await bill.getByRole('button', { name: 'بل روک لیں' }).click();
  await expect(bill.getByText('سامان دبائیں یا بولیں')).toBeVisible();
  await page.getByTitle('Type instead (testing)').click();
  await page.getByTestId('command-text').fill('دو کلو آلو، ایک چائے، چھ انڈے');
  await page.getByTestId('command-text').press('Enter');
  await expect(bill.getByText('740', { exact: true })).toBeVisible();

  await page.reload();                                                // closing the browser loses nothing
  await expect(bill.getByText('740', { exact: true })).toBeVisible();
  await bill.getByRole('button', { name: '1,000' }).click();
  await expect(bill.getByText('260', { exact: true })).toBeVisible();
  await bill.getByRole('button', { name: 'نقد ملا' }).dblclick();      // a double click saves one bill
  await expect(page.getByRole('status').getByText('واپس کریں 260')).toBeVisible();
  expect((await call(page, 'GET', '/invoices')).items).toMatchObject([{ total: 740, status: 'paid' }]);

  // The held bill (two kilo potatoes) goes into Ahmed's khata.
  await bill.getByRole('button', { name: /رکے ہوئے بل/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /آلو/ }).click();
  await expect(bill.getByText('2 × 80')).toBeVisible();
  await bill.getByRole('button', { name: 'کھاتے میں' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /احمد/ }).click();
  await expect(page.getByRole('heading', { name: 'احمد کے کھاتے میں لکھوں؟' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: /آلو/ }).click();   // only this part again: three kilo, not two
  await page.getByTestId('typed-part').fill('3');
  await page.getByTestId('typed-part').press('Enter');
  await expect(page.getByRole('dialog').getByText('240', { exact: true })).toBeVisible();
  await page.screenshot({ path: '../docs/report/screenshots/app/3-confirm.png' });
  expect((await call(page, 'GET', '/invoices')).items).toHaveLength(1);
  await page.getByRole('button', { name: 'ہاں، کر دو' }).click();
  await expect(bill.getByText('سامان دبائیں یا بولیں')).toBeVisible();
  expect((await call(page, 'GET', '/invoices')).items).toHaveLength(2);
  expect((await call(page, 'GET', '/products?q=آلو')).items[0].stockQty).toBe(5);

  // Weak internet: the server gets the command, but its reply is lost. The question still opens.
  await page.route('**/voice/commands', async (route) => { await route.fetch(); await route.abort(); });
  await page.getByTitle('Type instead (testing)').click();
  await page.getByTestId('command-text').fill('احمد کو بتا دو کہ آپ کی مشین تیار ہے');
  await page.getByTestId('command-text').press('Enter');
  await expect(page.getByRole('button', { name: 'ہاں، کر دو' })).toBeVisible();
});
