// Items: the starting list of a new shop, a price and stock through the confirmation, a photo, and the shopping list.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { call, login } from './helpers';

test('items: starting list, price, stock, own photo and the wholesaler list', async ({ page }) => {
  await login(page, 'owner', `0302${Math.floor(1_000_000 + Math.random() * 8_999_999)}`);
  await page.waitForURL(/onboarding/);
  await call(page, 'PUT', '/business/language', { language: 'ur' });
  await call(page, 'PUT', '/business/name', { name: 'المدینہ کریانہ' });
  await page.goto('/owner/items');

  await page.getByRole('button', { name: 'ہلدی' }).click();                 // this shop sells no turmeric
  await page.getByRole('button', { name: /^شامل کریں/ }).click();
  await expect(page.getByRole('row', { name: /دودھ/ })).toContainText('قیمت بتائیں');
  await expect(page.getByRole('row', { name: /ہلدی/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'دودھ: بدلیں' }).click();
  const form = page.getByRole('dialog', { name: 'دودھ' });
  await form.getByLabel(/^قیمت/).fill('220');
  await form.getByRole('button', { name: 'بدلیں' }).click();
  expect((await call(page, 'GET', '/products?limit=100')).items.find((p: { name: string }) => p.name === 'دودھ').price).toBeUndefined();   // nothing before yes
  await page.getByRole('button', { name: 'ہاں، کر دو' }).click();
  await expect(page.getByRole('row', { name: /دودھ/ })).toContainText('220');

  await page.getByRole('button', { name: 'دودھ: بدلیں' }).click();
  await form.getByLabel(/^دکان میں/).fill('40');
  await form.getByRole('button', { name: 'سامان آیا' }).click();
  await page.getByRole('button', { name: 'ہاں، کر دو' }).click();
  await expect(page.getByRole('row', { name: /دودھ/ })).toContainText('40 لیٹر');

  await page.getByRole('button', { name: 'دودھ: بدلیں' }).click();
  await form.getByLabel('اپنی تصویر').last().setInputFiles(path.resolve(__dirname, '../public/products/tea.webp'));
  await expect(form.getByRole('button', { name: 'اپنی تصویر' }).first()).toHaveAttribute('aria-pressed', 'true');
  await form.getByLabel('آخری تاریخ').fill(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }));
  await form.getByRole('button', { name: 'محفوظ کریں' }).click();
  const row = page.getByRole('row', { name: /دودھ/ });
  await expect(row).toContainText('تاریخ نکلنے والی');
  await expect.poll(() => row.locator('img').evaluate((i: HTMLImageElement) => i.src.includes('/photos/') && i.naturalWidth > 0)).toBe(true);   // really shown, not blocked

  const buy = page.getByRole('complementary', { name: 'منگوانا ہے' });
  await buy.getByRole('button', { name: /^آلو/ }).click();
  await page.getByRole('dialog', { name: 'آلو' }).getByRole('textbox').fill('25');
  await page.getByRole('dialog', { name: 'آلو' }).getByRole('button', { name: 'محفوظ کریں' }).click();
  await expect(buy.getByText('25', { exact: true })).toBeVisible();
  const link = await buy.getByRole('link', { name: 'ہول سیلر کو بھیجیں' }).getAttribute('href');
  expect(decodeURIComponent(link!)).toMatch(/^https:\/\/wa\.me\/\?text=[\s\S]*آلو: 25 کلو/);
  expect(decodeURIComponent(link!)).not.toContain('دودھ');
});
