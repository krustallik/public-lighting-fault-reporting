// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApi } from '@admin/services/adminApi';

function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('admin API client', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends credentialed JSON for authentication and unwraps API envelopes', async () => {
    fetchMock.mockImplementation(async () => response({ success: true, data: { id: 4, username: 'operator' } }));

    await expect(adminApi.login('operator', 'correct horse')).resolves.toEqual({ id: 4, username: 'operator' });
    await adminApi.logout();
    await adminApi.me();

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/\/admin\/auth\/login$/),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'operator', password: 'correct horse' }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/\/admin\/auth\/logout$/),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      expect.stringMatching(/\/admin\/auth\/me$/),
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('serializes inventory filters and CRUD payloads using the server field names', async () => {
    fetchMock.mockImplementation(async () => response({ success: true, data: { items: [] } }));

    await adminApi.listStreetLights({
      page: 2,
      limit: 30,
      search: 'SOL 001, Aténska',
      sortBy: 'inventory_number',
      sortOrder: 'asc',
    });
    await adminApi.getStreetLight(18);
    await adminApi.createStreetLight({ inventoryNumber: 'INV-18', latitude: 48.7, longitude: 21.2 });
    await adminApi.updateStreetLight(18, {
      inventoryNumber: 'INV-18A',
      latitude: 48.7,
      longitude: 21.2,
      allowOutside: true,
      updatedAt: '2026-10-01T10:00:00.000Z',
    });
    await adminApi.deleteStreetLight(18);

    const listUrl = new URL(fetchMock.mock.calls[0][0] as string, 'http://site.test');
    expect(listUrl.pathname).toBe('/api/admin/street-lights');
    expect(Object.fromEntries(listUrl.searchParams)).toEqual({
      page: '2',
      limit: '30',
      search: 'SOL 001, Aténska',
      sortBy: 'inventory_number',
      sortOrder: 'asc',
    });
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/admin\/street-lights\/18$/);
    // Only the three lamp fields are ever sent; the removed columns never reach the wire.
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({
      inventory_number: 'INV-18',
      latitude: 48.7,
      longitude: 21.2,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[3][1]?.body))).toEqual({
      inventory_number: 'INV-18A',
      latitude: 48.7,
      longitude: 21.2,
      allow_outside: true,
      updated_at: '2026-10-01T10:00:00.000Z',
    });
    expect(fetchMock.mock.calls[4][1]?.method).toBe('DELETE');
  });

  it('sends the inventory search, sort and report-period queries through the admin API', async () => {
    fetchMock.mockImplementation(async () =>
      response({ success: true, data: { items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } } }),
    );
    const controller = new AbortController();
    await adminApi.listStreetLights({ search: 'LP', signal: controller.signal });
    await adminApi.getInventoryAuditLogs();
    await adminApi.listStreetLights({ period: '7d', sortBy: 'report_count', sortOrder: 'desc' });

    expect(new URL(fetchMock.mock.calls[0][0] as string, 'http://site.test').search).toBe('?search=LP');
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/admin\/logs\/inventory$/);
    expect(Object.fromEntries(new URL(fetchMock.mock.calls[2][0] as string, 'http://site.test').searchParams)).toEqual({
      sortBy: 'report_count',
      sortOrder: 'desc',
      period: '7d',
    });
    expect(fetchMock.mock.calls[2][0]).not.toContain('status=');
  });

  it('sends a manual column choice and keeps the error code of a refused preview', async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: false,
            message: 'Vyberte ich ručne.',
            code: 'IMPORT_COLUMNS_UNKNOWN',
            details: { columns: ['a'], sample: [] },
          }),
          { status: 422 },
        ),
    );
    const file = new File(['a'], 'odd.csv');

    await expect(adminApi.importPreview(file, { number: 2, latitude: 0, longitude: 1 })).rejects.toMatchObject({
      message: 'Vyberte ich ručne.',
      code: 'IMPORT_COLUMNS_UNKNOWN',
      details: { columns: ['a'], sample: [] },
    });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/import\/preview\?columns=2%2C0%2C1$/);
  });

  it('explains a failed request whose body is not JSON', async () => {
    fetchMock.mockImplementation(async () => new Response('<html>too large</html>', { status: 413 }));
    await expect(adminApi.importPreview(new File(['a'], 'a.csv'))).rejects.toThrow('Súbor je príliš veľký');
  });

  const noAnswer =
    'Nepodarilo sa spojiť so serverom. Skontrolujte internet a skúste to znova. Ak iné stránky fungujú, server je vypnutý.';
  const serverFault =
    'Chyba je na strane servera, nie u vás. Skúste to znova o chvíľu. Ak sa zopakuje, dajte vedieť správcovi systému.';
  const serverDown = 'Server je dočasne nedostupný. Počkajte minútu a skúste to znova.';

  it.each([
    [500, 'Internal server error', serverFault],
    [502, undefined, serverDown],
    [503, 'x', serverDown],
    [504, undefined, serverDown],
    [403, 'Request origin is not allowed.', 'Túto akciu server nepovolil. Obnovte stránku a prihláste sa znova.'],
    [429, 'Too many requests', 'Priveľa požiadaviek za krátky čas. Počkajte niekoľko minút a skúste to znova.'],
    [413, undefined, 'Súbor je príliš veľký.'],
    [404, undefined, 'Požadovaný záznam sa nenašiel. Možno ho medzitým niekto odstránil.'],
    [409, 'Číslo stožiara 20557 už v evidencii existuje', 'Číslo stožiara 20557 už v evidencii existuje'],
    [400, undefined, 'Server požiadavku neprijal. Skontrolujte zadané údaje a skúste to znova.'],
  ])('says in words what a %s answer means, for data and for an export', async (status, message, shown) => {
    fetchMock.mockImplementation(async () => response({ success: false, message }, status));
    await expect(adminApi.getDashboardOverview()).rejects.toMatchObject({ message: shown, status });
    await expect(adminApi.exportStreetLights('csv')).rejects.toMatchObject({ message: shown, status });
  });

  it('tells a missing connection from a server that does not answer', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(adminApi.getDashboardOverview()).rejects.toThrow(noAnswer);
    await expect(adminApi.exportStreetLights('csv')).rejects.toThrow(noAnswer);
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(adminApi.getDashboardOverview()).rejects.toThrow(
      'Nie ste pripojení na internet. Skontrolujte Wi-Fi alebo kábel a skúste to znova.',
    );
    online.mockRestore();
  });

  it('passes a cancelled request on, so a page left behind shows no error', async () => {
    const controller = new AbortController();
    controller.abort();
    const cancelled = new DOMException('Aborted', 'AbortError');
    fetchMock.mockRejectedValue(cancelled);
    await expect(adminApi.listStreetLights({ signal: controller.signal })).rejects.toBe(cancelled);
  });

  it('treats a page that is not data as an unavailable server', async () => {
    fetchMock.mockImplementation(async () => new Response('<html></html>', { status: 200 }));
    await expect(adminApi.getDashboardOverview()).rejects.toThrow(serverDown);
  });

  it('keeps multipart boundaries browser-managed and encodes import preview identifiers', async () => {
    fetchMock.mockImplementation(async () => response({ success: true, data: { previewId: 'preview' } }));
    const file = new File(['inventory_number,latitude,longitude\nINV-1,48.7,21.2'], 'inventory.csv', {
      type: 'text/csv',
    });

    await adminApi.importPreview(file);
    await adminApi.getImportPreviewRows('preview/with space', 3, 25, 'action', 'desc');
    await adminApi.importConfirm('preview', true);
    await adminApi.getImportStatus(71);
    await adminApi.getImportRows(71, { outcome: 'created', limit: 12, cursor: 9 });

    const multipart = fetchMock.mock.calls[0][1] as RequestInit;
    expect(multipart.body).toBeInstanceOf(FormData);
    expect(new Headers(multipart.headers).has('Content-Type')).toBe(false);
    expect((multipart.body as FormData).get('file')).toBe(file);
    expect(fetchMock.mock.calls[1][0]).toContain(
      '/preview/preview%2Fwith%20space?page=3&limit=25&sortBy=action&sortOrder=desc',
    );
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({ previewId: 'preview', allowUpdate: true });
    expect(fetchMock.mock.calls[3][0]).toMatch(/\/imports\/71$/);
    expect(fetchMock.mock.calls[4][0]).toContain('/imports/71/rows?outcome=created&limit=12&cursor=9');
  });

  it('downloads a filtered export through the authenticated API client and loads technical settings and logs', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('/street-lights/export')
        ? new Response('id,inventory_number\r\n1,INV-1\r\n', {
            status: 200,
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename="street-lights-2026-10-18.csv"',
            },
          })
        : response({ success: true, data: [] }),
    );
    const anchor = document.createElement('a');
    const click = vi.spyOn(anchor, 'click').mockImplementation(() => undefined);
    const createElement = vi.spyOn(document, 'createElement').mockReturnValue(anchor);
    const NativeUrl = globalThis.URL;
    const createObjectUrl = vi.fn((_blob: Blob) => 'blob:local-street-light-export');
    const revokeObjectUrl = vi.fn();
    vi.stubGlobal(
      'URL',
      class URLWithObjectUrl extends NativeUrl {
        static createObjectURL = createObjectUrl;
        static revokeObjectURL = revokeObjectUrl;
      },
    );

    await adminApi.exportStreetLights('csv', { search: 'main street' });
    await adminApi.getActivityLogs();
    await adminApi.getImportBatches({ limit: 7, offset: 14 });
    await adminApi.getIntegrationLogs();

    expect(anchor.rel).toBe('noopener');
    expect(anchor.href).toBe('blob:local-street-light-export');
    expect(anchor.download).toBe('street-lights-2026-10-18.csv');
    expect(click).toHaveBeenCalledOnce();
    expect(createElement).toHaveBeenCalledWith('a');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/admin/street-lights/export?format=csv&search=main+street');
    expect(fetchMock.mock.calls[0][1]).toEqual({ credentials: 'include' });
    expect(fetchMock.mock.calls.slice(1).map(([url]) => new URL(url as string, 'http://site.test').pathname)).toEqual([
      '/api/admin/logs/activity',
      '/api/admin/logs/imports',
      '/api/admin/logs/integration',
    ]);
    expect(fetchMock.mock.calls[2][0]).toContain('?limit=7&offset=14');
    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(createObjectUrl.mock.calls[0][0]).toMatchObject({ type: 'text/csv;charset=utf-8', size: 30 });
    expect(revokeObjectUrl).not.toHaveBeenCalled();
  });

  it('downloads nothing when the server refuses the export', async () => {
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL');
    fetchMock.mockImplementation(async () => response({ success: false, message: 'Internal server error' }, 503));
    await expect(adminApi.exportStreetLights('csv')).rejects.toMatchObject({ status: 503 });
    expect(createObjectUrl).not.toHaveBeenCalled();
    createObjectUrl.mockRestore();
  });

  it('shares a single refresh request across concurrent expired-session calls and retries each once', async () => {
    let refreshCount = 0;
    const firstUnauthorized = new Set<string>();
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/admin/auth/refresh')) {
        refreshCount += 1;
        await Promise.resolve();
        return response({ success: true, data: { refreshed: true } });
      }
      if (!firstUnauthorized.has(url)) {
        firstUnauthorized.add(url);
        return response({ message: 'expired' }, 401);
      }
      return response({ success: true, data: { ok: true } });
    });

    await expect(Promise.all([adminApi.listStreetLights(), adminApi.getActivityLogs()])).resolves.toEqual([
      { ok: true },
      { ok: true },
    ]);

    expect(refreshCount).toBe(1);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/admin/street-lights')).length).toBe(2);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/admin/logs/activity')).length).toBe(2);
  });

  it('tries the refresh again on the next call when the first one got no answer', async () => {
    fetchMock.mockImplementation(async (input) => {
      if (String(input).includes('/admin/auth/refresh')) throw new TypeError('Failed to fetch');
      return response({ message: 'expired' }, 401);
    });
    await expect(adminApi.me()).rejects.toMatchObject({ status: 401 });
    await expect(adminApi.me()).rejects.toMatchObject({ status: 401 });
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/admin/auth/refresh'))).toHaveLength(2);
  });

  it('does not refresh login responses, reports server errors, and keeps silent session probes from redirecting', async () => {
    fetchMock
      .mockResolvedValueOnce(response({ message: 'Nesprávne používateľské meno alebo heslo' }, 401))
      .mockResolvedValueOnce(response({ message: 'refresh rejected' }, 401))
      .mockResolvedValueOnce(response({ message: 'refresh rejected' }, 401));

    await expect(adminApi.login('operator', 'bad password')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(adminApi.me()).rejects.toThrow('Vaše prihlásenie vypršalo. Prihláste sa znova.');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/admin\/auth\/me$/);
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/admin\/auth\/refresh$/);
  });

  it('reads and writes the contact-verification switches through the admin settings endpoints', async () => {
    fetchMock
      .mockResolvedValueOnce(
        response({
          success: true,
          data: {
            email: { enabled: true, configured: true, health: null },
            phone: { enabled: false, configured: true, health: null },
          },
        }),
      )
      .mockResolvedValueOnce(response({ success: true, data: { enabled: false, mailConfigured: true } }))
      .mockResolvedValueOnce(response({ success: true, data: { enabled: true, smsConfigured: true } }));

    expect(await adminApi.getContactVerificationSettings()).toEqual({
      email: { enabled: true, configured: true, health: null },
      phone: { enabled: false, configured: true, health: null },
    });
    await adminApi.setEmailVerificationSetting(false);
    await adminApi.setPhoneVerificationSetting(true);

    expect(fetchMock.mock.calls[0][0]).toMatch(/\/admin\/settings\/contact-verification$/);
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/admin\/settings\/email-verification$/);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ enabled: false }) });
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/admin\/settings\/phone-verification$/);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ enabled: true }) });
  });
});
