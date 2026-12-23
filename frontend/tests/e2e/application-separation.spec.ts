import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

test('public startup stays on map-first flow without bootstrapping admin authentication', async ({
  page,
  requestLedger,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByRole('region', { name: 'Mapa Košíc a evidovaných svetelných bodov' })).toBeVisible();
  expect(requestLedger.some((entry) => entry.pathname === '/api/admin/auth/me')).toBe(false);
  expect(requestLedger.some((entry) => entry.origin === 'http://127.0.0.1:5174')).toBe(false);
});

test('the guide is readable without JavaScript and leads back to the map', async ({ page, browser }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Ako na to' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Ako nahlásiť poruchu verejného osvetlenia v Košiciach',
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole('link', { name: 'Otvoriť mapu a nahlásiť poruchu' }).click();
  await expect(page).toHaveURL(/\/map$/);

  const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await plain.goto('http://127.0.0.1:5173/ako-nahlasit-poruchu');
  await expect(plain.getByText('+421 55 640 7345')).toBeVisible();
  await expect(plain.getByRole('button')).toHaveCount(0);
  await plain.getByRole('link', { name: 'EN', exact: true }).click();
  await expect(plain.getByRole('heading', { level: 1 })).toHaveText('How to report a street light fault in Košice');
  await plain.goto('http://127.0.0.1:5173/');
  await expect(plain.getByRole('heading', { name: 'Nahlásiť poruchu verejného osvetlenia v Košiciach' })).toBeVisible();
  await plain.context().close();
});

test('the guide and the map share the language and the theme', async ({ page }) => {
  await page.goto('/ako-nahlasit-poruchu');
  await page.getByRole('button', { name: 'Prepnúť tému: Tmavá' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'EN', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Switch theme: Light' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('link', { name: 'Open the map and report a fault' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: /Light map/ }).click();
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page).toHaveURL(/\/how-to-report-a-fault$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
