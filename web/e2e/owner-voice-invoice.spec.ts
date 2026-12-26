import { expect, test, type Page } from '@playwright/test';
import { login, shot } from './helpers';

// The whole story in mock mode: login, language, shop name, a voice command (typed), confirmation, a bill in the
// chat, the customer sees it live and replies. Every run uses new phone numbers, so it is a new shop.
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));
const ownerPhone = `0300${rnd()}`, customerPhone = `0321${rnd()}`;

const command = async (page: Page, text: string) => {
  const box = page.getByRole('main').getByTestId('command-text');
  if (!(await box.isVisible())) await page.getByRole('main').getByTitle('Type instead (testing)').click();
  await box.fill(text);
  await box.press('Enter');
};
const yes = (page: Page) => page.getByRole('button', { name: 'ہاں، کر دو' });

test('owner sends a bill by voice; the customer sees it live and replies', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await shot(page, '01_landing');
  await login(page, 'owner', ownerPhone);

  await expect(page).toHaveURL(/onboarding/);
  await page.getByRole('button', { name: 'اردو' }).click();
  await page.getByRole('button', { name: 'دکان کا نام بولیں' }).click();   // no microphone in the test browser: a text box appears
  await page.getByRole('textbox').fill('ریاض سلائی مشین');
  await shot(page, '02_onboarding');
  await page.getByRole('button', { name: 'شروع کریں' }).click();
  await expect(page.getByRole('heading', { name: 'ریاض سلائی مشین' })).toBeVisible();

  await command(page, `نیا گاہک احمد ${customerPhone}`);
  await yes(page).click();
  await expect(page.getByRole('heading', { name: 'احمد' })).toBeVisible();   // his chat opens

  await command(page, 'احمد کو بتا دو کہ آپ کی مشین تیار ہے');
  await yes(page).click();
  await expect(page.getByRole('main').getByText('آپ کی مشین تیار ہے', { exact: true })).toBeVisible();

  const customer = await (await browser.newContext()).newPage();
  await login(customer, 'customer', customerPhone);
  await expect(customer.getByRole('main').getByText('آپ کی مشین تیار ہے')).toBeVisible();

  // Something is missing: the app asks instead of guessing.
  await command(page, 'احمد کو سلائی مشین کا بل بھیج دو');
  await expect(page.getByRole('heading', { name: 'سلائی مشین کی قیمت کیا ہے؟' })).toBeVisible();
  await shot(page, '03_missing_price');
  await page.getByRole('button', { name: 'بند کریں' }).click();

  await command(page, 'احمد نے بارہ ہزار روپے کی سلائی مشین خریدی اور دو ہزار روپے ادا کیے');
  await expect(yes(page)).toBeVisible();
  await shot(page, '04_confirm');
  await expect(customer.getByText('INV-000001')).toHaveCount(0);             // nothing happens before Confirm
  await yes(page).click();

  await expect(page.getByText('INV-000001')).toBeVisible();
  await expect(customer.getByText('INV-000001')).toBeVisible();             // live, without a reload
  await expect(customer.getByRole('main').getByText('10,000').first()).toBeVisible();
  await customer.getByRole('textbox').fill('شکریہ، سامان مل گیا');
  await customer.getByRole('textbox').press('Enter');
  await expect(page.getByRole('main').getByText('شکریہ، سامان مل گیا')).toBeVisible();
  await shot(page, '05_owner_chat');
  await shot(customer, '06_customer_chat');

  await command(page, 'اس مہینے کس نے پیسے نہیں دیے');
  await expect(page.getByRole('heading', { name: 'آواز مددگار' })).toBeVisible();
  await expect(page.getByRole('main').getByText('10,000').first()).toBeVisible();
  await command(page, 'آج موسم کیسا رہے گا');
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('یہ دکان کا کام نہیں ہے');
  await page.getByRole('button', { name: 'بند کریں' }).click();
  await shot(page, '07_assistant');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'ریاض سلائی مشین' })).toBeVisible();
  await shot(page, '08_phone');
});
