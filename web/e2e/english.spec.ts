import { expect, test, type Page } from '@playwright/test';
import { call, login, shot } from './helpers';

// English: chosen before login, used by the whole shop and by the customer, written from left to right.
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));

/** Every word on the page is English: no letter of the Arabic script, and the page runs from left to right. */
async function allEnglish(page: Page, picture: string) {
  await expect(page.getByRole('status', { name: '…' })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  const labels = await page.locator('[aria-label], [title], [placeholder]').evaluateAll((all) => all.flatMap((e) => ['aria-label', 'title', 'placeholder'].map((a) => e.getAttribute(a) ?? '')));
  expect((await page.locator('body').innerText()).split('\n').concat(labels).filter((x) => /\p{Script=Arabic}/u.test(x)), picture).toEqual([]);
  await shot(page, `app/en-${picture}`);
}

test('the whole shop in English', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('link', { name: 'Shop owner' })).toBeVisible();
  await page.goto('/login/owner');
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await login(page, 'owner', `0300${rnd()}`, 'en');
  await expect(page).toHaveURL(/onboarding/);
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'English', pressed: true })).toBeVisible();
  await call(page, 'PUT', '/business/name', { name: 'Madina Store' });

  const phone = `0321${rnd()}`;
  const ahmed = (await call(page, 'POST', '/customers', { name: 'Ahmed', phone }))._id;
  await call(page, 'POST', '/products/starter', { keys: ['potato', 'tea', 'egg', 'milk'] });
  const items = (await call(page, 'GET', '/products')).items;
  for (const [name, price] of [['Potato', 80], ['Tea', 400], ['Eggs', 30]] as const) {
    const id = items.find((p: { name: string }) => p.name === name)._id;
    await call(page, 'PATCH', `/products/${id}`, { price });
    await call(page, 'POST', '/inventory/stock', { productId: id, action: 'add', qty: 50 });
  }

  // A sale by voice (typed), then into the khata: "Ahmed" is found, and the question is in English.
  await page.goto('/owner/sale');
  await page.getByTitle('Type instead (testing)').click();
  await page.getByTestId('command-text').fill('Two kilo potatoes, one tea, six eggs');
  await page.getByTestId('command-text').press('Enter');
  const bill = page.getByRole('complementary', { name: 'Bill' });
  await expect(bill.getByText('740', { exact: true })).toBeVisible();
  await allEnglish(page, '1-sale');
  await bill.getByRole('button', { name: 'To khata' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Ahmed/ }).click();
  await expect(page.getByRole('heading', { name: "Write it in Ahmed's khata?" })).toBeVisible();
  await allEnglish(page, '3-confirm');
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(bill.getByText('Press or say an item')).toBeVisible();
  expect((await call(page, 'GET', '/invoices')).items).toMatchObject([{ total: 740 }]);

  for (const [name, url] of [['2-khata', `/owner/khata?customer=${ahmed}`], ['4-orders', '/owner/orders'], ['5-items', '/owner/items'], ['6-today', '/owner/today']]) {
    await page.goto(url);
    await expect(page.getByRole('main')).toBeVisible();
    await allEnglish(page, name);
  }

  // The customer, on a phone.
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await customer.goto('/login/customer');
  await customer.getByRole('button', { name: 'English' }).click();
  await login(customer, 'customer', phone, 'en');
  await expect(customer.getByText('What do you need?').or(customer.getByPlaceholder('What do you need?')).first()).toBeVisible();
  expect(await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);   // nothing is cut off
  await expect(customer.getByText('740').first()).toBeVisible();
  await allEnglish(customer, '7-customer-phone');

  // Back to Urdu: the page turns round again.
  await page.getByRole('button', { name: 'Shop', exact: true }).click();
  await page.getByRole('button', { name: 'اردو' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('link', { name: 'فروخت' })).toBeVisible();
});
