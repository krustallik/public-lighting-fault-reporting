import { expect, markRequestIntercepted, test } from './fixtures';
import type { Page, TestInfo } from '@playwright/test';

const API_LIGHT_POINTS = 'http://127.0.0.1:5173/api/light-points';

async function expectReportDraftUrl(page: Page, expectedStep: 1 | 2 | 3) {
  await expect
    .poll(() => {
      const url = new URL(page.url());
      return (
        url.pathname === '/report' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          url.searchParams.get('draft') ?? '',
        ) &&
        url.searchParams.get('step') === String(expectedStep)
      );
    })
    .toBe(true);
}

async function returnPoints(
  page: Page,
  points: Array<Record<string, unknown>>,
  requestLedger: Parameters<typeof markRequestIntercepted>[0],
) {
  await page.route(API_LIGHT_POINTS, async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ success: true, data: points }),
    });
  });
}

async function attachVisual(page: Page, testInfo: TestInfo, name: string) {
  await testInfo.attach(name, {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
}

async function assertMapLayout(page: Page, viewportWidth: number) {
  const result = await page.evaluate(() => {
    const region = document.querySelector<HTMLElement>('[role="region"]');
    const wrapper = region?.parentElement;
    const map = document.querySelector<HTMLElement>('.leaflet-container');
    const top = document.querySelector<HTMLElement>('[data-testid="map-controls-top"]');
    const bottom = document.querySelector<HTMLElement>('[data-testid="map-controls-bottom"]');
    const attribution = document.querySelector<HTMLElement>('.leaflet-control-attribution');
    const zoom = document.querySelector<HTMLElement>('.leaflet-control-zoom');
    if (!wrapper || !map || !top || !bottom || !attribution || !zoom) return null;
    const rect = (element: HTMLElement) => {
      const box = element.getBoundingClientRect();
      return {
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
        width: box.width,
        height: box.height,
      };
    };
    const a = rect(top);
    const b = rect(bottom);
    const c = rect(attribution);
    return {
      wrapper: rect(wrapper),
      map: rect(map),
      top: a,
      bottom: b,
      bottomHeight: b.height,
      attribution: c,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      topBottomOverlap: a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
      bottomCoversAttribution: b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top,
      topCoversZoom: a.left < rect(zoom).right,
      // A button narrower than its text stays inside the page while the text runs over its edge.
      cutOffButtons: [...top.querySelectorAll('button')]
        .filter((button) => button.scrollWidth > button.clientWidth)
        .map((button) => button.textContent),
      bottomCenterOffset: Math.abs((b.left + b.right) / 2 - document.documentElement.clientWidth / 2),
    };
  });

  expect(result).not.toBeNull();
  expect(result!.wrapper.width).toBe(viewportWidth);
  expect(result!.wrapper.height).toBeGreaterThanOrEqual(700);
  expect(result!.map.width).toBe(viewportWidth);
  expect(result!.map.height).toBeGreaterThanOrEqual(700);
  expect(result!.documentWidth).toBeLessThanOrEqual(result!.viewportWidth);
  expect(result!.top.right).toBeLessThanOrEqual(viewportWidth);
  expect(result!.topCoversZoom).toBe(false);
  expect(result!.cutOffButtons).toEqual([]);
  expect(result!.topBottomOverlap).toBe(false);
  expect(result!.bottomCoversAttribution).toBe(false);
  expect(result!.bottomCenterOffset).toBeLessThanOrEqual(1);
  expect(result!.bottomHeight).toBeLessThan(150);
}

test('fullscreen map is minimal, localized, and renders accessible provider attribution', async ({
  page,
  requestLedger,
}, testInfo) => {
  await returnPoints(page, [], requestLedger);
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/map');

  await expect(page.getByRole('region', { name: 'Mapa Košíc a evidovaných svetelných bodov' })).toBeVisible();
  await expect(page.getByText('Vyberte svetelný bod na mape a nahláste jeho poruchu.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'SK – Slovenčina' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'EN – Angličtina' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vycentrovať mapu na polohu zariadenia' })).toBeEnabled();
  // The only report target is a recorded lamp: no manual / custom-location path exists.
  await expect(page.getByRole('button', { name: /Pokračovať bez výberu|Otvoriť formulár/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Evidované svetelné body|Recorded light points/ })).toHaveCount(0);
  await expect(page.locator('details')).toHaveCount(0);
  await expect(page.getByLabel('Zemepisná šírka')).toHaveCount(0);
  await expect(page.getByLabel('Zemepisná dĺžka')).toHaveCount(0);
  await expect(page.getByRole('list', { name: /svetelné body/i })).toHaveCount(0);
  await expect(page.locator('.leaflet-control-attribution')).toContainText('Synthetic local tiles');
  await expect(page.locator('.leaflet-tile')).not.toHaveCount(0);
  await assertMapLayout(page, 1365);
  await attachVisual(page, testInfo, 'map-desktop-light');

  await page.getByRole('button', { name: /Prepnúť tému mapy/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.leaflet-tile').first()).toHaveAttribute('src', /\/tiles\/dark\//);
  await expect(page.locator('.leaflet-control-attribution')).toContainText('Synthetic local tiles');
  await expect(page.getByText(/API KEY REQUIRED/i)).toHaveCount(0);
  await attachVisual(page, testInfo, 'map-desktop-dark');
  expect(requestLedger.filter((entry) => !entry.permitted)).toEqual([]);
});

test('mobile map controls fit at 390×844 and 320×700 in both themes without covering attribution', async ({
  page,
  requestLedger,
}, testInfo) => {
  await returnPoints(page, [], requestLedger);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/map');
  await expect(page.getByRole('region', { name: 'Mapa Košíc a evidovaných svetelných bodov' })).toBeVisible();
  await assertMapLayout(page, 390);
  await attachVisual(page, testInfo, 'map-mobile-390-light');

  await page.getByRole('button', { name: /Prepnúť tému mapy/ }).click();
  await assertMapLayout(page, 390);
  await attachVisual(page, testInfo, 'map-mobile-390-dark');

  await page.setViewportSize({ width: 320, height: 700 });
  await assertMapLayout(page, 320);
  await attachVisual(page, testInfo, 'map-mobile-320-dark');
  await page.getByRole('button', { name: 'EN – Angličtina' }).click();
  await expect(page.getByRole('region', { name: 'Map of Košice and recorded street lights' })).toBeVisible();
  await expect(page.getByText('Select a street light on the map to report its fault.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'EN – English' })).toHaveAttribute('aria-pressed', 'true');
  await assertMapLayout(page, 320);
  await page.setViewportSize({ width: 360, height: 740 });
  await assertMapLayout(page, 360);
  expect(requestLedger.filter((entry) => !entry.permitted)).toEqual([]);
});

const LAMP_42 = { id: 42, inventory_number: 'SYNTHETIC-LP-42', latitude: 48.7164, longitude: 21.2611 };

async function returnLamp(
  page: Page,
  point: { id: number; inventory_number: string; latitude: number; longitude: number },
  requestLedger: Parameters<typeof markRequestIntercepted>[0],
) {
  await page.route(`${API_LIGHT_POINTS}/${point.id}`, async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ success: true, data: point }),
    });
  });
}

test('clicking a lamp goes straight to the form, and language/theme switching keeps the chosen lamp', async ({
  page,
  requestLedger,
}) => {
  await returnPoints(page, [{ ...LAMP_42, id: 31, inventory_number: 'SYNTHETIC-LP-31' }], requestLedger);
  await returnLamp(page, { ...LAMP_42, id: 31, inventory_number: 'SYNTHETIC-LP-31' }, requestLedger);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/map');
  await page.getByRole('button', { name: 'EN – Angličtina' }).click();
  await expect(page.locator('.leaflet-tile').first()).toHaveAttribute('src', /\/tiles\/light\//);
  await page.getByRole('button', { name: /Switch map theme/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.leaflet-tile').first()).toHaveAttribute('src', /\/tiles\/dark\//);
  await expect(page.locator('.light-point-marker')).toBeVisible();
  await page.locator('.light-point-marker').click();
  // The popup carries the city's lamp ID and one action; no address, type or status.
  await expect(page.locator('.lightPointPopup')).toContainText('SYNTHETIC-LP-31');
  await expect(page.locator('.lightPointPopup')).not.toContainText(/address|LED|active/i);
  await page.locator('.lightPointPopupButton').click();
  // No confirmation dialog: the form opens directly with the lamp preselected.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectReportDraftUrl(page, 1);
  await expect(page.getByRole('heading', { name: 'Public lighting fault report form' })).toBeVisible();
  await expect(page.getByTestId('selected-lamp')).toContainText('SYNTHETIC-LP-31');
  await expect(page.locator('#detailDescription')).toHaveValue('');
  expect(requestLedger.filter((entry) => entry.method === 'POST')).toEqual([]);
});

test('lamps remain selectable from map markers by keyboard without a permanent point list', async ({
  page,
  requestLedger,
}) => {
  await returnPoints(page, [LAMP_42], requestLedger);
  await returnLamp(page, LAMP_42, requestLedger);
  await page.goto('/map');
  await expect(page.getByRole('button', { name: /Evidované svetelné body|Recorded light points/ })).toHaveCount(0);
  const marker = page.locator('.light-point-marker');
  await expect(marker).toBeVisible();
  await expect(marker).toHaveAttribute('aria-label', /SYNTHETIC-LP-42/);
  await marker.focus();
  await page.keyboard.press('Enter');
  const selectPoint = page.getByRole('button', { name: 'Vybrať tento svetelný bod', exact: true });
  await expect(selectPoint).toBeVisible();
  await selectPoint.click();
  await expectReportDraftUrl(page, 1);
  await expect(page.getByTestId('selected-lamp')).toContainText('SYNTHETIC-LP-42');
  expect(requestLedger.filter((entry) => !entry.permitted)).toEqual([]);
});

test('clicking an empty map area does not create a report target', async ({ page, requestLedger }) => {
  await returnPoints(page, [], requestLedger);
  await page.goto('/map');
  const bounds = await page.locator('.leaflet-container').boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.click(bounds!.x + bounds!.width * 0.78, bounds!.y + bounds!.height * 0.38);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/map$/);
  expect(requestLedger.filter((entry) => entry.method === 'POST')).toEqual([]);
});

test('device location can be retried after browser permission changes from denied to granted and only recenters', async ({
  page,
  requestLedger,
}) => {
  const origin = 'http://127.0.0.1:5173';
  await returnPoints(page, [], requestLedger);
  await page.context().grantPermissions([], { origin });
  await page.goto('/map');

  const recenter = page.getByRole('button', { name: 'Vycentrovať mapu na polohu zariadenia' });
  await expect(recenter).toBeEnabled();
  // Nothing is requested on entry, so a blocked permission is not reported until the visitor taps.
  await expect(page.getByRole('status').filter({ hasText: 'Poloha nie je povolená.' })).toHaveCount(0);
  await recenter.click();
  await expect(page.getByRole('status').filter({ hasText: 'Poloha nie je povolená.' })).toBeVisible();

  await page.context().grantPermissions(['geolocation'], { origin });
  await page.context().setGeolocation({ latitude: 48.6972647672, longitude: 21.2644255873, accuracy: 25 });
  await recenter.click();
  await expect(page.getByRole('status').filter({ hasText: 'Poloha nie je povolená.' })).toHaveCount(0);
  // The device position moves the viewport and is drawn as a dot, but it is never a target or a dialog.
  await expect(page.locator('.device-location-marker')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/map$/);
  expect(requestLedger.filter((entry) => !entry.permitted)).toEqual([]);
});

test('lamp request failure is a compact warning and no manual report path is offered', async ({
  page,
  requestLedger,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(API_LIGHT_POINTS, async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: '{"success":false}',
    });
  });
  await page.goto('/map');
  const warning = page.getByRole('status').filter({ hasText: 'Svetelné body sa teraz nepodarilo načítať' });
  await expect(warning).toBeVisible();
  const warningHeight = await warning.evaluate((element) => element.getBoundingClientRect().height);
  expect(warningHeight).toBeLessThan(80);
  await expect(page.getByRole('button', { name: /Otvoriť formulár|Pokračovať bez výberu/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'EN – Angličtina' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'The street lights could not be loaded right now' }),
  ).toBeVisible();
  expect(requestLedger.filter((entry) => entry.method === 'POST')).toEqual([]);
  expect(requestLedger.filter((entry) => !entry.permitted)).toEqual([]);
});

test('unavailable map offers a lamp-number search instead of a manual form', async ({ page, requestLedger }) => {
  await returnPoints(page, [LAMP_42, { ...LAMP_42, id: 43, inventory_number: 'SOL 001, Aténska' }], requestLedger);
  await returnLamp(page, LAMP_42, requestLedger);
  await page.route(
    (url) => url.hostname === 'synthetic.invalid',
    async (route) => {
      markRequestIntercepted(requestLedger, route.request());
      await route.abort('failed');
    },
  );
  await page.goto('/map');

  await expect(page.getByRole('heading', { name: 'Mapa momentálne nie je dostupná' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Otvoriť formulár a zadať miesto ručne/ })).toHaveCount(0);
  const search = page.getByRole('searchbox', { name: 'Hľadať podľa čísla svetelného bodu' });
  await expect(search).toBeVisible();
  await search.fill('LP-42');
  await page.getByRole('button', { name: 'SYNTHETIC-LP-42' }).click();
  await expectReportDraftUrl(page, 1);
  await expect(page.getByTestId('selected-lamp')).toContainText('SYNTHETIC-LP-42');
  expect(requestLedger.filter((entry) => entry.method === 'POST')).toEqual([]);
});

test('lamp → bilingual form → result', async ({ page, requestLedger }) => {
  const point = { id: 73, inventory_number: 'SYNTHETIC-FULL-FLOW-73', latitude: 48.7164, longitude: 21.2611 };
  await returnPoints(page, [point], requestLedger);
  await returnLamp(page, point, requestLedger);
  let localPayload = '';
  await page.route('http://127.0.0.1:5173/api/reports', async (route) => {
    markRequestIntercepted(requestLedger, route.request());
    localPayload = route.request().postData() ?? '';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        success: true,
        duplicate: false,
        filesReceived: 0,
        receiptId: '00000000-0000-4000-8000-000000000073',
      }),
    });
  });

  await page.goto('/map');
  await page.getByRole('button', { name: 'EN – Angličtina' }).click();
  await page.locator('.light-point-marker').click();
  await page.locator('.lightPointPopupButton').click();

  await expect(page.getByRole('heading', { name: 'Public lighting fault report form' })).toBeVisible();
  await expect(page.getByText('Form submission language: English (en)')).toBeVisible();
  await expect(page.getByTestId('selected-lamp')).toContainText('SYNTHETIC-FULL-FLOW-73');
  await page.getByLabel('Fault description (optional)').fill('Synthetic full-flow details.');
  await page.getByRole('radio', { name: 'Damaged pole' }).check();
  await page.getByLabel('Phone number *').fill('+421901234567');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Email *').fill('synthetic-full-flow@example.test');
  await page.getByRole('checkbox', { name: 'I agree to the further processing of my personal data' }).check();

  const responsePromise = page.waitForResponse(
    (response) => response.url() === 'http://127.0.0.1:5173/api/reports' && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await page.getByRole('button', { name: 'Save report locally' }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  expect(localPayload).toContain('name="lightPointId"\r\n\r\n73\r\n');
  expect(localPayload).toContain('name="properties[detail_decription]"\r\n\r\nSynthetic full-flow details.\r\n');
  await expect(page.getByRole('heading', { name: 'Report stored locally — not officially accepted' })).toBeVisible();
  expect(requestLedger.filter((entry) => !entry.permitted)).toEqual([]);
  expect(requestLedger.filter((entry) => entry.method === 'POST').map((entry) => entry.pathname)).toEqual([
    '/api/reports',
  ]);
});
