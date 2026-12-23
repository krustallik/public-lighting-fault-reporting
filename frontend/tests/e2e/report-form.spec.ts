import AxeBuilder from '@axe-core/playwright';
import { expect, markRequestIntercepted, test } from './fixtures';
import type { Page, Response } from '@playwright/test';

const SUBMIT_URL = 'http://127.0.0.1:5173/api/reports';
const SEEDED_LAMP = 'E2E-SEED-1';
const DETAIL_LABEL = /^(Bližší popis poruchy \(nepovinné\)|Fault description \(optional\))$/;

/** Opens the report form for the lamp the e2e database is seeded with (id 1). */
async function openLamp(page: Page, viewport?: { width: number; height: number }) {
  if (viewport) await page.setViewportSize(viewport);
  await page.addInitScript(() => {
    // A reload must keep the app's draft ID and step query parameters intact.
    // Seed only the initial test navigation, before a draft URL exists.
    if (new URLSearchParams(window.location.search).has('draft')) return;
    window.history.replaceState(
      {
        usr: { reportTarget: { kind: 'light-point', lightPointId: 1 } },
        key: 'synthetic-target',
        idx: 0,
      },
      '',
      '/report',
    );
  });
  await page.goto('/report');
  await expect(page.getByRole('heading', { name: 'Formulár nahlásenia poruchy' })).toBeVisible();
  await expect(page.getByTestId('selected-lamp')).toContainText(SEEDED_LAMP);
}

async function scanAccessibility(page: Page, state: string) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(result.violations, `axe WCAG violations in ${state}: ${JSON.stringify(result.violations)}`).toEqual([]);
}

async function fillStepOne(page: Page, faultName = 'Svietidlo vôbec nesvieti') {
  await page.getByLabel(DETAIL_LABEL).fill('Synthetic lamp report details.');
  await page.getByRole('radio', { name: faultName }).check();
  await page.getByLabel('Tel. kontakt na Vás *').fill('+421901234567');
  await page.getByRole('button', { name: 'Ďalej' }).click();
  await expect(page.getByText(/Krok 2 z [23]/)).toBeVisible();
}

async function fillContact(page: Page) {
  await page.getByLabel('E-mail *').fill('synthetic-user@example.test');
  await page.getByRole('checkbox', { name: 'Súhlasím s ďalším spracovávaním mojich osobných údajov' }).check();
}

async function submitReport(page: Page): Promise<Response> {
  const responsePromise = page.waitForResponse(
    (response) => response.url() === SUBMIT_URL && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Pokračovať na kontrolu' }).click();
  await page.getByRole('button', { name: 'Uložiť hlásenie lokálne' }).click();
  return responsePromise;
}

test('valid Q flow sends the lamp id and files and shows the receipt on desktop', async ({ page, requestLedger }) => {
  await openLamp(page, { width: 1365, height: 900 });
  await scanAccessibility(page, 'clean step one');
  await fillStepOne(page);
  await scanAccessibility(page, 'step two');
  await fillContact(page);
  await page.getByLabel('Prílohy').setInputFiles([
    { name: 'fixture-one.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('ffd8ffe000104a4649460001', 'hex') },
    { name: 'fixture-two.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 synthetic') },
  ]);
  await expect(page.getByText('fixture-one.jpg')).toBeVisible();
  await expect(page.getByText('fixture-two.pdf')).toBeVisible();

  let payload = '';
  await page.route(SUBMIT_URL, async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    payload = route.request().postData() ?? '';
    await route.continue();
  });
  const response = await submitReport(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ success: true, filesReceived: 2 });
  expect(body.receiptId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

  // The resident gave a lamp id and a text; no locality, block, target or address fields exist.
  expect(payload).toContain('name="lightPointId"\r\n\r\n1\r\n');
  expect(payload).toContain('name="properties[detail_decription]"\r\n\r\nSynthetic lamp report details.\r\n');
  for (const removed of [
    'properties[ulica_miesto_poruchy_lokalita]',
    'properties[lokalizacia_blok]',
    'name="reportTarget"',
    'automaticAddress',
  ]) {
    expect(payload).not.toContain(removed);
  }

  await expect(
    page.getByRole('heading', { name: 'Hlásenie uložené lokálne — nie je oficiálne prijaté' }),
  ).toBeVisible();
  await expect(page.getByText(/Neodoslalo sa do systému mesta AUSEMIO a mesto ho neprijalo/)).toBeVisible();
  await expect(page.getByText(/issue reference|external reference/i)).toHaveCount(0);
  await scanAccessibility(page, 'local success result');
  expect(requestLedger.filter((entry) => entry.method === 'POST').map((entry) => entry.pathname)).toEqual([
    '/api/reports',
  ]);
});

test('the form shows no address, locality, block or coordinate controls and makes no address requests', async ({
  page,
  requestLedger,
}) => {
  await openLamp(page);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByText(/Ulica|Lokalita|Lokalizácia - Blok|Pred blokom/)).toHaveCount(0);
  await expect(page.getByTestId('location-assistance')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Kopírovať súradnice/ })).toHaveCount(0);
  await expect(page.getByLabel(DETAIL_LABEL)).toHaveValue('');
  await fillStepOne(page);
  expect(requestLedger.filter((entry) => entry.method === 'POST')).toEqual([]);
  expect(requestLedger.some((entry) => /address|target-validation/.test(entry.pathname))).toBe(false);
});

test('restores the in-progress report and selected files after a browser reload', async ({ page }) => {
  await openLamp(page);
  await fillStepOne(page);
  await fillContact(page);
  await page
    .getByLabel('Prílohy')
    .setInputFiles([
      { name: 'reload-fixture.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('reload-safe fixture') },
    ]);
  await expect(page.getByText('reload-fixture.jpg')).toBeVisible();

  const savedUrl = page.url();
  expect(new URL(savedUrl).searchParams.get('draft')).toMatch(/^[0-9a-f-]{36}$/i);
  expect(new URL(savedUrl).searchParams.get('step')).toBe('2');
  await page.evaluate(() => {
    window.history.replaceState({ usr: null, key: 'cleared-report-target', idx: 0 }, '', window.location.href);
  });
  await page.reload();

  await expect(page.getByRole('heading', { name: 'Formulár nahlásenia poruchy' })).toBeVisible();
  expect(
    await page.evaluate(() => {
      const state = window.history.state as { usr?: { reportTarget?: unknown } } | null;
      return state?.usr?.reportTarget ?? null;
    }),
  ).toBeNull();
  expect(new URL(page.url()).searchParams.get('draft')).toBe(new URL(savedUrl).searchParams.get('draft'));
  expect(new URL(page.url()).searchParams.get('step')).toBe('2');
  await expect(page.getByText('Krok 2 z 2')).toBeVisible();
  await expect(page.getByLabel('E-mail *')).toHaveValue('synthetic-user@example.test');
  await expect(
    page.getByRole('checkbox', { name: 'Súhlasím s ďalším spracovávaním mojich osobných údajov' }),
  ).toBeChecked();
  await expect(page.getByText('reload-fixture.jpg')).toBeVisible();
  const restoredAttachmentContents = await page.evaluate(async (draftId) => {
    if (!draftId) throw new Error('The report draft ID is missing after reload.');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('plfr-public-report-attachments', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open the browser attachment store.'));
    });
    try {
      const record = await new Promise<{ files?: Array<{ content?: Blob }> } | undefined>((resolve, reject) => {
        const request = database
          .transaction('draft-attachments', 'readonly')
          .objectStore('draft-attachments')
          .get(draftId);
        request.onsuccess = () => resolve(request.result as { files?: Array<{ content?: Blob }> } | undefined);
        request.onerror = () => reject(request.error ?? new Error('Could not read the restored attachment.'));
      });
      const content = record?.files?.[0]?.content;
      if (!(content instanceof Blob)) throw new Error('The restored attachment content is missing.');
      return content.text();
    } finally {
      database.close();
    }
  }, new URL(savedUrl).searchParams.get('draft'));
  expect(restoredAttachmentContents).toBe('reload-safe fixture');

  await page.getByRole('button', { name: 'Späť' }).click();
  await expect(page.getByText('Krok 1 z 2')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('step')).toBe('1');
  await expect(page.getByTestId('selected-lamp')).toContainText(SEEDED_LAMP);
  await expect(page.getByLabel(DETAIL_LABEL)).toHaveValue('Synthetic lamp report details.');
});

test('enabled OTP uses the fake mail provider and gates the final submit', async ({ page, requestLedger }) => {
  const verificationRoute = 'http://127.0.0.1:5173/api/reports/email-verification/';
  await page.route(`${verificationRoute}**`, async (route) => {
    const url = new URL(route.request().url());
    url.port = '5001';
    await route.continue({ url: url.toString() });
  });
  // The OTP capability and the final submit must use the same backend JWT
  // secret; the OTP test server intentionally has its own isolated key.
  await page.route(SUBMIT_URL, async (route) => {
    const url = new URL(route.request().url());
    url.port = '5001';
    await route.continue({ url: url.toString() });
  });
  await openLamp(page);
  await fillStepOne(page);
  await page.getByLabel('E-mail *').fill('otp-e2e@example.test');
  await page.getByRole('checkbox', { name: 'Súhlasím s ďalším spracovávaním mojich osobných údajov' }).check();
  await scanAccessibility(page, 'email verification requested');

  const sendResponse = page.waitForResponse(
    (response) =>
      response.url().includes('/api/reports/email-verification/request') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Poslať kód' }).click();
  expect((await sendResponse).status()).toBe(200);
  const fakeDelivery = await page.request.get('http://127.0.0.1:5001/__test/email-verification/latest-code');
  expect(fakeDelivery.status()).toBe(200);
  const { code, email } = (await fakeDelivery.json()) as { code: string; email: string };
  expect(email).toBe('otp-e2e@example.test');

  await page.reload();
  expect(new URL(page.url()).searchParams.get('draft')).not.toBeNull();
  expect(new URL(page.url()).searchParams.get('step')).toBe('2');
  await expect(page.getByText('Krok 2 z 3')).toBeVisible();
  await expect(page.getByLabel('Jednorazový kód')).toHaveValue('');
  expect(
    requestLedger.filter((entry) => entry.method === 'POST' && entry.pathname.endsWith('/email-verification/request')),
  ).toHaveLength(1);

  await page.getByLabel('Jednorazový kód').fill(code);
  const verifyResponse = page.waitForResponse(
    (response) =>
      response.url().includes('/api/reports/email-verification/verify') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Overiť e-mail' }).click();
  expect((await verifyResponse).status()).toBe(200);
  await expect(page.getByText('Krok 3 z 3')).toBeVisible();
  await page.waitForFunction(() =>
    Object.keys(sessionStorage).some((key) => key.startsWith('plfr:public-report-verification:v1:')),
  );
  await page.reload();
  await expect(page.getByText('Krok 3 z 3')).toBeVisible();
  await scanAccessibility(page, 'verified final review step');

  await page.getByRole('button', { name: /^Sp/ }).click();
  await expect(page.getByText('Krok 2 z 3')).toBeVisible();
  await expect(page.getByText('E-mail je overený.')).toBeVisible();
  await scanAccessibility(page, 'verified contact step after Back');
  const continueButton = page.getByRole('button', { name: /kontrol/ });
  await continueButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Krok 3 z 3')).toBeVisible();

  const submitResponsePromise = page.waitForResponse(
    (response) => response.url().endsWith('/api/reports') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Uložiť hlásenie lokálne' }).click();
  const submitResponse = await submitResponsePromise;
  expect(submitResponse.status()).toBe(200);
  await expect(
    page.getByRole('heading', { name: 'Hlásenie uložené lokálne — nie je oficiálne prijaté' }),
  ).toBeVisible();
  const emailPosts = requestLedger.filter(
    (entry) => entry.method === 'POST' && entry.pathname.includes('email-verification'),
  );
  expect(emailPosts.map((entry) => entry.pathname)).toEqual([
    '/api/reports/email-verification/request',
    '/api/reports/email-verification/verify',
  ]);
  expect(requestLedger.some((entry) => /ausemio\.io/.test(entry.origin))).toBe(false);
});

test('Q99 flow sends its literal code and free text to the server', async ({ page, requestLedger }) => {
  await openLamp(page);
  await page.getByRole('radio', { name: 'Iný druh poruchy' }).check();
  await expect(page.getByRole('textbox', { name: 'Iný druh poruchy' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Iný druh poruchy' }).fill('Synthetic Q99 description.');
  await page.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }).check();
  await expect(page.getByRole('textbox', { name: 'Iný druh poruchy' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Iný druh poruchy' }).check();
  const otherFault = page.getByRole('textbox', { name: 'Iný druh poruchy' });
  await expect(otherFault).toBeVisible();
  await expect(otherFault).toHaveValue('');
  await otherFault.fill('Synthetic Q99 description.');
  await page.getByLabel('Tel. kontakt na Vás *').fill('+421901234567');
  await page.getByRole('button', { name: 'Ďalej' }).click();
  await fillContact(page);

  let payload = '';
  await page.route(SUBMIT_URL, async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    payload = route.request().postData() ?? '';
    await route.continue();
  });
  const response = await submitReport(page);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ success: true, filesReceived: 0 });
  expect(payload).toContain('name="properties[typ_poruchy]"\r\n\r\nQ99\r\n');
  expect(payload).toContain('name="properties[iny_druh_poruchy]"\r\n\r\nSynthetic Q99 description.\r\n');
  await expect(
    page.getByRole('heading', { name: 'Hlásenie uložené lokálne — nie je oficiálne prijaté' }),
  ).toBeVisible();
  await scanAccessibility(page, 'Q99 local result');
  expect(requestLedger.filter((entry) => entry.method === 'POST').map((entry) => entry.pathname)).toEqual([
    '/api/reports',
  ]);
});

test('required-field errors are associated, recover after correction, and work at a mobile viewport', async ({
  page,
}) => {
  await openLamp(page, { width: 390, height: 844 });
  await scanAccessibility(page, 'mobile step one');
  await page.getByRole('button', { name: 'Ďalej' }).click();
  const phone = page.getByLabel('Tel. kontakt na Vás *');
  await expect(page.locator('#faultType-error')).toContainText('Vyberte typ poruchy');
  await expect(page.locator('#phone-error')).toContainText('platné telefónne číslo');
  await expect(phone).toHaveAttribute('aria-invalid', 'true');
  await expect(phone).toHaveAttribute('aria-describedby', /phone-error.*phone-hint/);
  await scanAccessibility(page, 'mobile validation errors');

  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
  }));
  expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth);

  await phone.fill('+421901234567');
  const firstFault = page.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' });
  await firstFault.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('radio', { name: 'Svietidlo sa rozsvieti a po určitom čase / niekoľkých minútach zhasne' }),
  ).toBeChecked();

  const next = page.getByRole('button', { name: 'Ďalej' });
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Krok 2 z 2')).toBeVisible();
  await page.getByRole('button', { name: 'Späť' }).click();
  await expect(phone).toHaveValue('+421901234567');
  await expect(
    page.getByRole('radio', { name: 'Svietidlo sa rozsvieti a po určitom čase / niekoľkých minútach zhasne' }),
  ).toBeChecked();
});

test('a report the city did not confirm sends the resident to the mailbox and survives a reload', async ({
  page,
  requestLedger,
}) => {
  await page.route('**/api/reports/submission/status', async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ forwarding: true }) });
  });
  await page.route(SUBMIT_URL, async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:5173', 'Access-Control-Allow-Credentials': 'true' },
      body: JSON.stringify({
        success: true,
        duplicate: false,
        forwarded: false,
        unconfirmed: true,
        retryAfterSeconds: 600,
        filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      }),
    });
  });
  await openLamp(page, { width: 320, height: 720 });
  await fillStepOne(page);
  await page.getByLabel('E-mail *').fill('synthetic-user@example.test');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Pokračovať na kontrolu' }).click();
  await page.getByRole('button', { name: 'Odoslať hlásenie' }).click();
  await expect(page.getByRole('heading', { name: 'Čakáme na potvrdenie od mesta' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Odoslať znova o 9:/ })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await scanAccessibility(page, 'waiting for the city');

  await page.reload();
  await expect(page.getByText('Skontrolujte poštu synthetic-user@example.test')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Odoslať znova o 9:/ })).toBeDisabled();
  expect(requestLedger.filter((entry) => entry.method === 'POST')).toHaveLength(1);
});

test('contact-step footer wraps without horizontal overflow at a narrow mobile viewport', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openLamp(page, { width: 320, height: 720 });
  await fillStepOne(page);
  const footer = page.getByTestId('report-form-footer');
  await expect(footer).toBeVisible();

  const dimensions = await footer.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
  expect(dimensions.clientWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(
    await page
      .getByRole('button', { name: 'Pokračovať na kontrolu' })
      .evaluate((button) => getComputedStyle(button).transitionDuration),
  ).toBe('0s');
  await scanAccessibility(page, 'narrow mobile contact step');

  await fillContact(page);
  await page.getByRole('button', { name: 'Pokračovať na kontrolu' }).click();
  const summary = page.getByRole('dialog', { name: 'Zhrnutie hlásenia' });
  await expect(summary).toContainText('synthetic-user@example.test');
  const box = (await summary.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(await summary.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: 'Uložiť hlásenie lokálne' })).toBeInViewport();
  await scanAccessibility(page, 'summary before sending');
  await page.keyboard.press('Escape');
  await expect(summary).toHaveCount(0);
});

function lampJson(id: number, inventoryNumber: string) {
  return JSON.stringify({
    success: true,
    data: { id, inventory_number: inventoryNumber, latitude: 48.7, longitude: 21.25 },
  });
}

test('target changes discard stale light-point response data', async ({ page, requestLedger }) => {
  let releaseFirstResponse!: () => void;
  const firstResponseReleased = new Promise<void>((resolve) => {
    releaseFirstResponse = resolve;
  });
  let firstResponseWasReturned!: () => void;
  const firstResponseReturned = new Promise<void>((resolve) => {
    firstResponseWasReturned = resolve;
  });

  await page.route('http://127.0.0.1:5173/api/light-points/*', async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    if (id === '1') {
      await firstResponseReleased;
      firstResponseWasReturned();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: lampJson(1, 'SYNTHETIC-1'),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: lampJson(2, 'SYNTHETIC-2'),
    });
  });

  const staleResponse = page.waitForResponse((response) => response.url().endsWith('/api/light-points/1'));
  await page.addInitScript(() => {
    window.history.replaceState(
      { usr: { reportTarget: { kind: 'light-point', lightPointId: 1 } }, key: 'target-a', idx: 0 },
      '',
      '/report',
    );
  });
  await page.goto('/report', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.history.pushState(
      { usr: { reportTarget: { kind: 'light-point', lightPointId: 2 } }, key: 'target-b', idx: 1 },
      '',
      '/report',
    );
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const lamp = page.getByTestId('selected-lamp');
  await expect(lamp).toContainText('SYNTHETIC-2');
  releaseFirstResponse();
  await firstResponseReturned;
  await staleResponse;
  await expect(lamp).toContainText('SYNTHETIC-2');
  await expect(lamp).not.toContainText('SYNTHETIC-1');
  await expect(page.getByLabel(DETAIL_LABEL)).toHaveValue('');
});

test('same-lamp locale changes preserve user edits without refetch', async ({ page, requestLedger }) => {
  let requestCount = 0;
  await page.route('http://127.0.0.1:5173/api/light-points/1', async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    requestCount += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: lampJson(1, 'SYNTHETIC-SAME'),
    });
  });

  await page.addInitScript(() => {
    window.history.replaceState(
      { usr: { reportTarget: { kind: 'light-point', lightPointId: 1 } }, key: 'same-target', idx: 0 },
      '',
      '/report',
    );
  });
  await page.goto('/report');
  await page.waitForLoadState('networkidle');
  const detail = page.locator('#detailDescription');
  await expect(page.getByTestId('selected-lamp')).toContainText('SYNTHETIC-SAME');
  await expect(detail).toHaveValue('');
  const initialPointRequestCount = requestCount;

  await detail.fill('Synthetic user-edited details.');
  await page.getByRole('button', { name: 'EN – Angličtina' }).click();
  await expect(page.getByRole('button', { name: 'EN – English' })).toHaveAttribute('aria-pressed', 'true');
  await expect(detail).toHaveValue('Synthetic user-edited details.');

  await detail.fill('');
  await page.getByRole('button', { name: 'SK – Slovak' }).click();
  await expect(page.getByRole('button', { name: 'SK – Slovenčina' })).toHaveAttribute('aria-pressed', 'true');
  await expect(detail).toHaveValue('');
  expect(requestCount).toBe(initialPointRequestCount);
});

test('a report that is too large is refused with an explanation', async ({ page }) => {
  await openLamp(page);
  await fillStepOne(page);
  await fillContact(page);
  await page.getByLabel('Prílohy').setInputFiles({
    name: 'over-local-cap.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(65, 65)]),
  });

  const response = await submitReport(page);
  expect(response.status()).toBe(413);
  await expect(page.getByRole('heading', { name: 'Hlásenie sa nepodarilo odoslať' })).toBeVisible();
  await expect(page.getByText('REPORT_TOO_LARGE', { exact: true })).toHaveCount(0);
  await scanAccessibility(page, 'resource-limit result');
});

test('a file that only pretends to be a photo is refused with an explanation', async ({ page }) => {
  await openLamp(page);
  await fillStepOne(page);
  await fillContact(page);
  await page
    .getByLabel('Prílohy')
    .setInputFiles({ name: 'program.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('MZ this is a program') });

  const response = await submitReport(page);
  expect(response.status()).toBe(400);
  await expect(page.getByText(/Niektorá príloha nie je fotografia ani PDF/)).toBeVisible();
  await page.getByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' }).click();
  await page.getByRole('button', { name: 'Odstrániť prílohu program.jpg' }).click();
  await expect(page.getByText('program.jpg')).toHaveCount(0);
});

test('an unavailable server is reported and the report is not sent a second time', async ({ page, requestLedger }) => {
  await openLamp(page);
  await fillStepOne(page);
  await fillContact(page);
  await page.route(SUBMIT_URL, async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    await route.abort('failed');
  });

  const requestPromise = page.waitForRequest((request) => request.url() === SUBMIT_URL && request.method() === 'POST');
  await page.getByRole('button', { name: 'Pokračovať na kontrolu' }).click();
  await page.getByRole('button', { name: 'Uložiť hlásenie lokálne' }).click();
  await requestPromise;
  await expect(page.getByRole('heading', { name: 'Hlásenie sa nepodarilo odoslať' })).toBeVisible();
  await expect(page.getByText('REPORT_CONNECTION_FAILED')).toHaveCount(0);
  await expect(page.getByText('Nepodarilo sa spojiť so serverom.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' })).toBeVisible();
  await scanAccessibility(page, 'unavailable result');
  expect(requestLedger.filter((entry) => entry.method === 'POST').map((entry) => entry.pathname)).toEqual([
    '/api/reports',
  ]);
});

test('direct result navigation keeps the current missing-state fallback', async ({ page }) => {
  await page.goto('/result');
  await expect(page.getByRole('heading', { name: 'Výsledok hlásenia' })).toBeVisible();
  await expect(page.getByText('Nie je tu žiadne odoslané hlásenie.')).toBeVisible();
  await scanAccessibility(page, 'direct result fallback');
});

test('a phone may be written in the usual ways and the resident sees how it was understood', async ({
  page,
  requestLedger,
}) => {
  await openLamp(page, { width: 390, height: 844 });
  await page.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }).check();
  const phone = page.getByLabel('Tel. kontakt na Vás *');
  const next = page.getByRole('button', { name: 'Ďalej' });
  for (const invalid of ['601234567', '+4219012345678901', '+021234567', 'telefón']) {
    await phone.fill(invalid);
    await next.click();
    await expect(page.locator('#phone-error')).toContainText('platné telefónne číslo');
    await expect(phone).toHaveValue(invalid);
  }
  await phone.fill('+420 601 234 567');
  await expect(page.getByText('Vaše číslo: +420601234567')).toBeVisible();
  await phone.fill('0901 234 567');
  await expect(page.locator('#phone-error')).toHaveCount(0);
  await expect(page.getByText('Vaše číslo: +421901234567')).toBeVisible();
  await next.click();
  await expect(page.getByText('Krok 2 z 2')).toBeVisible();
  expect(requestLedger.filter((entry) => !entry.permitted)).toEqual([]);
});

test('a browser that forbids storage still opens the map and the form', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    }
  });
  await openLamp(page);
  await expect(page.getByRole('heading', { name: 'Formulár nahlásenia poruchy' })).toBeVisible();
  await expect(page.getByText(/nepodarilo uložiť do tohto prehliadača/)).toBeVisible();
});

test('English locale translates all public form labels, options and validation and preserves chosen data', async ({
  page,
}) => {
  await openLamp(page);
  await page.getByLabel(DETAIL_LABEL).fill('Kept across locale change');
  await page.getByRole('button', { name: 'EN – Angličtina' }).click();

  await expect(page.getByRole('heading', { name: 'Public lighting fault report form' })).toBeVisible();
  await expect(page.getByLabel('Fault description (optional)')).toHaveValue('Kept across locale change');
  await expect(page.getByRole('group', { name: 'Fault type *' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Street light does not turn on' })).toBeVisible();
  await expect(page.getByLabel('Phone number *')).toBeVisible();
  await expect(page.getByText(/without the country code is taken as Slovak/)).toBeVisible();

  await page.getByLabel('Phone number *').fill('601234567');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText(/Enter a valid phone number/)).toBeVisible();
  await expect(page.getByText('Select a fault type')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Public lighting fault report form' })).toBeVisible();
});
