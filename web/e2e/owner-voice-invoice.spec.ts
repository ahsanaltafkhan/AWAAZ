import { expect, test, type Page } from '@playwright/test';
import { call, login, shot } from './helpers';

// The whole story in mock mode: login, language, shop name, a voice command (typed), confirmation, a bill in the
// chat, the customer sees it live and replies. Every run uses new phone numbers, so it is a new shop.
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));
const ownerPhone = `0300${rnd()}`, customerPhone = `0321${rnd()}`;

const command = async (page: Page, text: string) => {
  const box = page.getByTestId('command-text');
  if (!(await box.isVisible())) await page.getByRole('main').getByTitle('Type instead (testing)').click();
  await box.fill(text);
  await box.press('Enter');
};
const later = (page: Page) => page.getByRole('button', { name: 'بعد میں دوں گا' });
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
  await expect(page).toHaveURL(/owner\/sale/);                                // selling opens first
  await expect(page.getByRole('banner').getByText('ریاض سلائی مشین')).toBeVisible();
  await page.getByRole('link', { name: 'کھاتہ' }).click();
  await expect(page).toHaveURL(/owner\/khata/);

  await command(page, `نیا گاہک احمد ${customerPhone}`);
  await yes(page).click();
  await expect(page.getByRole('heading', { name: 'احمد نے دینے ہیں' })).toBeVisible();   // his account opens

  await command(page, 'احمد کو بتا دو کہ آپ کی مشین تیار ہے');
  await yes(page).click();
  const chat = page.getByRole('complementary', { name: 'پیغام' });
  await expect(chat.getByText('آپ کی مشین تیار ہے', { exact: true })).toBeVisible();

  const customer = await (await browser.newContext()).newPage();
  await login(customer, 'customer', customerPhone);
  await customer.getByRole('button', { name: 'دکان سے بات' }).click();        // the chat opens over the customer's page
  await expect(customer.getByRole('dialog').getByText('آپ کی مشین تیار ہے')).toBeVisible();

  // Something is missing: the app asks instead of guessing.
  await call(page, 'POST', '/products', { name: 'سلائی مشین', stockQty: 5 });   // only items of the shop can be sold; this one has no price yet
  await command(page, 'احمد کو سلائی مشین کا بل بھیج دو');
  await later(page).click();
  await expect(page.getByRole('heading', { name: 'سلائی مشین کی قیمت کیا ہے؟' })).toBeVisible();
  await shot(page, '03_missing_price');
  await page.getByRole('button', { name: 'بند کریں' }).click();

  await command(page, 'احمد نے بارہ ہزار روپے کی سلائی مشین خریدی اور دو ہزار روپے ادا کیے');
  await later(page).click();                                                 // paid now or later? He said only a part was paid
  await expect(yes(page)).toBeVisible();
  await shot(page, '04_confirm');
  await expect(customer.getByText('INV-000001')).toHaveCount(0);             // nothing happens before Confirm
  await yes(page).click();

  await expect(chat.getByText('INV-000001')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: /سلائی مشین/ }).click();
  await expect(page.getByRole('main').getByText('INV-000001')).toBeVisible();
  await expect(page.getByRole('main').getByText('10,000').first()).toBeVisible();   // the balance in his account
  await expect(customer.getByText('INV-000001')).toBeVisible();             // live, without a reload
  await expect(customer.getByRole('dialog').getByText('10,000').first()).toBeVisible();
  await expect(customer.getByRole('main').getByText('10,000').first()).toBeVisible();   // and on their balance
  await customer.getByRole('dialog').getByRole('textbox').fill('شکریہ، سامان مل گیا');
  await customer.getByRole('dialog').getByRole('textbox').press('Enter');
  await expect(chat.getByText('شکریہ، سامان مل گیا')).toBeVisible();
  await shot(page, '05_owner_chat');
  await shot(customer, '06_customer_chat');

  await command(page, 'اس مہینے کس نے پیسے نہیں دیے');
  await expect(page.getByRole('dialog').getByText('10,000').first()).toBeVisible();
  await page.getByRole('button', { name: 'بند کریں' }).click();
  await command(page, 'آج موسم کیسا رہے گا');
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('یہ دکان کا کام نہیں ہے');
  await page.getByRole('button', { name: 'بند کریں' }).click();
  // What was said before is kept in the shop menu.
  await page.getByRole('button', { name: 'دکان', exact: true }).click();
  await page.getByRole('button', { name: 'پہلے کیا کہا' }).click();
  await expect(page.getByRole('dialog').getByText('اس مہینے کس نے پیسے نہیں دیے')).toBeVisible();
  await shot(page, '07_history');
  await page.keyboard.press('Escape');

  // The search finds him by sound: Ahmed is احمد.
  await page.getByRole('button', { name: 'تلاش', exact: true }).click();
  await page.getByRole('searchbox', { name: 'سامان یا گاہک' }).fill('Ahmed');
  await expect(page.getByRole('dialog').getByRole('link', { name: 'احمد' })).toBeVisible();
  await page.getByRole('dialog').getByRole('link', { name: 'احمد' }).click();
  await expect(page.getByRole('heading', { name: 'احمد نے دینے ہیں' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole('banner').getByText('ریاض سلائی مشین')).toBeVisible();
  await shot(page, '08_phone');
  await customer.context().close();
  await page.context().close();
});
