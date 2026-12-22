// @vitest-environment jsdom
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { AdminAuthProvider } from '@admin/context/AdminAuthContext';
import AdminApp from '@admin/App';

const { api } = vi.hoisted(() => ({
  api: {
    me: vi.fn(), login: vi.fn(), logout: vi.fn(),
    listStreetLights: vi.fn(), getStreetLight: vi.fn(), createStreetLight: vi.fn(),
    updateStreetLight: vi.fn(), deleteStreetLight: vi.fn(), exportStreetLights: vi.fn(), createAdminAccount: vi.fn(),
    importPreview: vi.fn(), getImportPreviewRows: vi.fn(), importConfirm: vi.fn(),
    getImportStatus: vi.fn(), getImportRows: vi.fn(),
    getEmailVerificationSetting: vi.fn(), setEmailVerificationSetting: vi.fn(),
    getAusemioForwardingSetting: vi.fn(async () => ({ enabled: false, allowed: false, target: '' })), setAusemioForwardingSetting: vi.fn(),
    getInventoryAuditLogs: vi.fn(),
    getActivityLogs: vi.fn(), getImportBatches: vi.fn(), getIntegrationLogs: vi.fn(), getFaultReportHistory: vi.fn(), getDashboardOverview: vi.fn(),
  },
}));

vi.mock('@admin/services/adminApi', () => ({ adminApi: api }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const admin = { id: 7, username: 'synthetic-admin', fullName: 'Synthetic Admin' };
const lightPointRow = {
  id: 31,
  inventory_number: 'P5-SYNTHETIC-31',
  latitude: '48.7164',
  longitude: '21.2611',
  created_at: '2026-10-01T10:00:00.000Z',
  updated_at: '2026-10-01T10:00:00.000Z',
};

function renderAdmin(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminAuthProvider><AdminApp /></AdminAuthProvider>
    </MemoryRouter>
  );
}

function CurrentPath({ onChange }: { onChange: (pathname: string) => void }) {
  const { pathname } = useLocation();
  useEffect(() => onChange(pathname), [onChange, pathname]);
  return null;
}

function CurrentNavigate({ onReady }: { onReady: (navigate: NavigateFunction) => void }) {
  const navigate = useNavigate();
  useEffect(() => onReady(navigate), [navigate, onReady]);
  return null;
}

function CurrentUrl({ onChange }: { onChange: (url: string) => void }) {
  const location = useLocation();
  useEffect(() => onChange(`${location.pathname}${location.search}`), [location.pathname, location.search, onChange]);
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem('plfr-admin-theme');
  api.me.mockResolvedValue(admin);
  api.login.mockResolvedValue(admin);
  api.logout.mockResolvedValue({ message: 'ok' });
  api.listStreetLights.mockResolvedValue({ items: [lightPointRow], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } });
  api.getStreetLight.mockResolvedValue(lightPointRow);
  api.createStreetLight.mockResolvedValue(lightPointRow);
  api.updateStreetLight.mockResolvedValue(lightPointRow);
  api.deleteStreetLight.mockResolvedValue({ message: 'ok' });
  api.exportStreetLights.mockResolvedValue(undefined);
  api.importPreview.mockResolvedValue({
    previewId: 'synthetic-preview', filename: 'synthetic.csv', totalRows: 1,
    results: [{ rowIndex: 1, inventoryNumber: 'P5-IMPORT-1', action: 'create' }],
    pagination: { page: 1, limit: 25, totalPages: 1 },
    summary: { toCreate: 1, toUpdate: 0, unchanged: 0, skipped: 0, errors: 0 },
  });
  api.importConfirm.mockResolvedValue({ batchId: 81, status: 'queued', totalRows: 1 });
  api.getImportStatus.mockResolvedValue({
    id: 81, filename: 'synthetic.csv', uploaded_by_admin_id: 7, uploaded_by_username: 'synthetic-admin',
    total_rows: 1, created_rows: 1, updated_rows: 0, skipped_rows: 0, failed_rows: 0,
    successful_rows: 1, applied_rows: 1, unchanged_rows: 0, status: 'completed',
    created_at: '2026-10-01T10:00:00.000Z', queued_at: '2026-10-01T10:00:00.000Z',
    started_at: '2026-10-01T10:00:01.000Z', completed_at: '2026-10-01T10:00:02.000Z',
  });
  api.getImportRows.mockResolvedValue({ items: [], nextCursor: null });
  api.getInventoryAuditLogs.mockResolvedValue([]);
  api.getImportPreviewRows.mockResolvedValue({
    previewId: 'synthetic-preview', filename: 'synthetic.csv', totalRows: 1,
    results: [{ rowIndex: 1, inventoryNumber: 'P5-IMPORT-1', action: 'create' }],
    pagination: { page: 1, limit: 25, totalPages: 1 },
    summary: { toCreate: 1, toUpdate: 0, unchanged: 0, skipped: 0, errors: 0 },
  });
  api.getEmailVerificationSetting.mockResolvedValue({ enabled: false, resendConfigured: true });
  api.setEmailVerificationSetting.mockResolvedValue({ enabled: true, resendConfigured: true });
  api.getActivityLogs.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
  api.getInventoryAuditLogs.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
  api.getImportBatches.mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0, page: 1, totalPages: 1 });
  api.getIntegrationLogs.mockResolvedValue([]);
  api.getFaultReportHistory.mockResolvedValue({ items: [], total: 0 });
  api.getDashboardOverview.mockResolvedValue({ inventoryTotal: 1, reports24h: 0, reports7d: 0, reports30d: 0, recent: [] });
});

describe('separated admin application', () => {
  it('renders the protected dashboard at the origin root when deployed on a dedicated admin host', async () => {
    vi.stubEnv('VITE_ADMIN_BASE_PATH', '/');
    vi.resetModules();
    const [{ default: RootAdminApp }, { AdminAuthProvider: RootAdminAuthProvider }] = await Promise.all([
      import('@admin/App'),
      import('@admin/context/AdminAuthContext'),
    ]);

    render(
      <MemoryRouter initialEntries={['/']}>
        <RootAdminAuthProvider><RootAdminApp /></RootAdminAuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Prehľad verejného osvetlenia' })).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Prehľad' }).getAttribute('aria-current')).toBe('page');
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Svetelné body' }).getAttribute('aria-current')).toBeNull();
    expect(api.me).toHaveBeenCalledTimes(1);
  });

  it('bootstraps /me, redirects protected deep links to login, and returns after login', async () => {
    const user = userEvent.setup();
    api.me.mockResolvedValueOnce(null);
    renderAdmin('/panel-svietidla/street-lights');

    expect(await screen.findByRole('heading', { name: 'Admin prihlásenie' })).toBeTruthy();
    expect(api.me).toHaveBeenCalledTimes(1);
    await user.type(screen.getByLabelText('Používateľské meno'), 'synthetic-admin');
    await user.type(screen.getByLabelText('Heslo'), 'synthetic-password');
    await user.click(screen.getByRole('button', { name: 'Prihlásiť sa' }));

    expect(await screen.findByRole('heading', { name: 'Svetelné body (1)' })).toBeTruthy();
    expect(api.login).toHaveBeenCalledWith('synthetic-admin', 'synthetic-password');
    expect(await screen.findByText('P5-SYNTHETIC-31')).toBeTruthy();
  });

  it('restores an existing session from the login URL to the canonical admin root', async () => {
    const onPathChange = vi.fn();

    render(
      <MemoryRouter initialEntries={['/panel-svietidla/login']}>
        <CurrentPath onChange={onPathChange} />
        <AdminAuthProvider><AdminApp /></AdminAuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Prehľad verejného osvetlenia' })).toBeTruthy();
    expect(onPathChange).toHaveBeenCalledWith('/panel-svietidla/');
  });

  it('validates and creates an inventory record before opening its real admin detail view', async () => {
    const user = userEvent.setup();
    renderAdmin('/panel-svietidla/street-lights/new');
    expect(await screen.findByRole('heading', { name: 'Nový svetelný bod' })).toBeTruthy();
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Svetelné body' }).getAttribute('aria-current')).toBe('page');
    await user.type(screen.getByLabelText('Číslo stožiara *'), 'P5-NEW-1');
    await user.clear(screen.getByLabelText('Zemepisná šírka *'));
    await user.type(screen.getByLabelText('Zemepisná šírka *'), '48.71');
    await user.clear(screen.getByLabelText('Zemepisná dĺžka *'));
    await user.type(screen.getByLabelText('Zemepisná dĺžka *'), '21.25');
    await user.click(screen.getByRole('button', { name: 'Uložiť' }));

    expect(await screen.findByRole('heading', { name: 'Svetelný bod P5-SYNTHETIC-31' })).toBeTruthy();
    expect(api.createStreetLight).toHaveBeenCalledWith(expect.objectContaining({
      inventoryNumber: 'P5-NEW-1', latitude: 48.71, longitude: 21.25,
    }));
    expect(api.getStreetLight).toHaveBeenCalledWith(31);
  });

  it('previews an import from the dashboard, confirms it, tracks status, and opens import history', async () => {
    const user = userEvent.setup();
    renderAdmin('/panel-svietidla/');
    expect(await screen.findByRole('heading', { name: 'Import svetelných bodov' })).toBeTruthy();
    await user.upload(screen.getByLabelText('Súbor'), new File(['inventory_number,latitude,longitude\nP5-IMPORT-1,48.7,21.2'], 'synthetic.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    expect(await screen.findByRole('heading', { name: 'Náhľad: synthetic.csv' })).toBeTruthy();
    expect(screen.getByText('P5-IMPORT-1')).toBeTruthy();
    await screen.findByRole('button', { name: 'Náhľad importu' });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Zoradiť podľa Akcia, vzostupne' }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Akcia, vzostupne' }));
    await waitFor(() => expect(api.getImportPreviewRows).toHaveBeenCalledWith('synthetic-preview', 1, 25, 'action', 'asc'));
    await user.click(screen.getByRole('button', { name: 'Potvrdiť import' }));
    expect(await screen.findByText(/Dávka #81: dokončená/)).toBeTruthy();
    await user.click(screen.getByRole('link', { name: 'Otvoriť históriu importov' }));
    expect(await screen.findByRole('heading', { name: 'Záznamy' })).toBeTruthy();
    await waitFor(() => expect(api.getImportBatches).toHaveBeenCalled());
    expect(api.importPreview).toHaveBeenCalledWith(expect.any(File));
    expect(api.importConfirm).toHaveBeenCalledWith('synthetic-preview', false);
  });

  it('announces import sort state and ignores out-of-order preview responses', async () => {
    const user = userEvent.setup();
    let navigate: NavigateFunction = () => {};
    const onNavigate = (next: NavigateFunction) => { navigate = next; };
    let resolveOlder!: (value: { previewId: string; filename: string; totalRows: number; results: Array<{ rowIndex: number; inventoryNumber: string; action: string; message: string }>; pagination: { page: number; limit: number; totalPages: number }; summary: { toCreate: number; toUpdate: number; unchanged: number; skipped: number; errors: number } }) => void;
    let resolveLatest!: typeof resolveOlder;
    const olderResponse = new Promise<Parameters<typeof resolveOlder>[0]>((resolve) => { resolveOlder = resolve; });
    const latestResponse = new Promise<Parameters<typeof resolveOlder>[0]>((resolve) => { resolveLatest = resolve; });

    render(
      <MemoryRouter initialEntries={['/panel-svietidla/']}>
        <CurrentNavigate onReady={onNavigate} />
        <AdminAuthProvider><AdminApp /></AdminAuthProvider>
      </MemoryRouter>
    );
    await screen.findByRole('heading', { name: 'Import svetelných bodov' });
    await user.upload(screen.getByLabelText('Súbor'), new File(['inventory_number,latitude,longitude\nP5-IMPORT-1,48.7,21.2'], 'synthetic.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    await screen.findByRole('heading', { name: 'Náhľad: synthetic.csv' });
    await screen.findByRole('button', { name: 'Náhľad importu' });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Zoradiť podľa Akcia, vzostupne' }) as HTMLButtonElement).disabled).toBe(false));

    api.getImportPreviewRows
      .mockImplementationOnce(() => olderResponse)
      .mockImplementationOnce(() => latestResponse);
    await act(async () => navigate('/panel-svietidla/?preview=synthetic-preview&sortBy=action&sortOrder=asc'));
    await waitFor(() => expect(api.getImportPreviewRows).toHaveBeenCalledTimes(1));
    await act(async () => navigate('/panel-svietidla/?preview=synthetic-preview&sortBy=message&sortOrder=asc'));
    await waitFor(() => expect(api.getImportPreviewRows).toHaveBeenCalledTimes(2));

    expect(api.getImportPreviewRows).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('columnheader').find((header) => header.textContent?.includes('Riadok'))?.getAttribute('aria-sort')).toBe('none');
    expect(screen.getAllByRole('columnheader').find((header) => header.textContent?.includes('Správa'))?.getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getByRole('button', { name: 'Zoradiť podľa Riadok, vzostupne' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Zoradiť podľa Akcia, vzostupne' }).hasAttribute('disabled')).toBe(true);

    const response = (message: string) => ({
      previewId: 'synthetic-preview', filename: 'synthetic.csv', totalRows: 1,
      results: [{ rowIndex: 1, inventoryNumber: 'P5-IMPORT-1', action: 'create', message }],
      pagination: { page: 1, limit: 25, totalPages: 1 },
      summary: { toCreate: 1, toUpdate: 0, unchanged: 0, skipped: 0, errors: 0 },
    });

    await act(async () => { resolveLatest(response('latest requested sort')); await latestResponse; });
    expect(await screen.findByText('latest requested sort')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').find((header) => header.textContent?.includes('Správa'))?.getAttribute('aria-sort')).toBe('ascending');
    await act(async () => { resolveOlder(response('stale earlier sort')); await olderResponse; });
    expect(screen.getByText('latest requested sort')).toBeTruthy();
    expect(screen.queryByText('stale earlier sort')).toBeNull();
  });

  it('keeps the displayed import sort state when the requested sort fails', async () => {
    const user = userEvent.setup();
    renderAdmin('/panel-svietidla/');
    await screen.findByRole('heading', { name: 'Import svetelných bodov' });
    await user.upload(screen.getByLabelText('Súbor'), new File(['inventory_number,latitude,longitude\nP5-IMPORT-1,48.7,21.2'], 'synthetic.csv', { type: 'text/csv' }));
    await user.click(screen.getByRole('button', { name: 'Náhľad importu' }));
    await screen.findByRole('heading', { name: 'Náhľad: synthetic.csv' });
    await screen.findByRole('button', { name: 'Náhľad importu' });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Zoradiť podľa Akcia, vzostupne' }) as HTMLButtonElement).disabled).toBe(false));

    api.getImportPreviewRows.mockRejectedValueOnce(new Error('sort request failed'));
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Akcia, vzostupne' }));

    expect(await screen.findByText('sort request failed')).toBeTruthy();
    expect(screen.getByText('P5-IMPORT-1')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').find((header) => header.textContent?.includes('Riadok'))?.getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getAllByRole('columnheader').find((header) => header.textContent?.includes('Akcia'))?.getAttribute('aria-sort')).toBe('none');
  });

  it('triggers export, redirects the legacy settings route, and loads logs through the admin client', async () => {
    const user = userEvent.setup();
    const inventory = renderAdmin('/panel-svietidla/street-lights');
    expect(await screen.findByText('P5-SYNTHETIC-31')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Export/ }));
    await user.click(screen.getByRole('menuitem', { name: 'CSV' }));
    expect(api.exportStreetLights).toHaveBeenCalledWith('csv', expect.any(Object));
    inventory.unmount();

    const settings = renderAdmin('/panel-svietidla/settings');
    expect(await screen.findByRole('heading', { name: 'Prehľad verejného osvetlenia' })).toBeTruthy();
    expect(await screen.findByRole('checkbox', { name: /Overovať e-mail/ })).toBeTruthy();
    settings.unmount();

    renderAdmin('/panel-svietidla/logs');
    expect(await screen.findByRole('heading', { name: 'Záznamy' })).toBeTruthy();
    await waitFor(() => expect(api.getActivityLogs).toHaveBeenCalled());
    expect(api.getInventoryAuditLogs).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Integrácia' })).toBeNull();
  });

  it('clamps an out-of-range generic page in an import-log deep link and reloads that page', async () => {
    let currentUrl = '';
    const recordUrl = (url: string) => { currentUrl = url; };
    api.getImportBatches.mockResolvedValue({ items: [], total: 51, limit: 25, offset: 0, page: 1, totalPages: 3 });
    render(
      <MemoryRouter initialEntries={['/panel-svietidla/logs?tab=imports&page=99']}>
        <CurrentUrl onChange={recordUrl} />
        <AdminAuthProvider><AdminApp /></AdminAuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(api.getImportBatches).toHaveBeenLastCalledWith({ page: 3, limit: 25 }));
    await waitFor(() => expect(currentUrl).toBe('/panel-svietidla/logs?tab=imports&page=3'));
    expect(screen.getByLabelText('Stránkovanie').textContent).toContain('Strana 3 z 3');
  });

  it('remembers each log tab page independently when switching between tabs', async () => {
    const user = userEvent.setup();
    for (const load of [api.getActivityLogs, api.getInventoryAuditLogs, api.getImportBatches]) {
      load.mockResolvedValue({ items: [], total: 75, limit: 25, offset: 0, page: 1, totalPages: 3 });
    }
    let currentUrl = '';
    const recordUrl = (url: string) => { currentUrl = url; };
    render(
      <MemoryRouter initialEntries={['/panel-svietidla/logs']}>
        <CurrentUrl onChange={recordUrl} />
        <AdminAuthProvider><AdminApp /></AdminAuthProvider>
      </MemoryRouter>
    );

    await screen.findByRole('heading', { name: 'Záznamy' });
    await user.click(screen.getByRole('button', { name: 'Ďalšia strana' }));
    await waitFor(() => expect(api.getActivityLogs).toHaveBeenLastCalledWith({ page: 2, limit: 25 }));
    await waitFor(() => expect(currentUrl).toContain('activityPage=2'));

    await user.click(screen.getByRole('tab', { name: 'Zmeny inventára' }));
    await waitFor(() => expect(api.getInventoryAuditLogs).toHaveBeenLastCalledWith({ page: 1, limit: 25 }));
    await user.click(screen.getByRole('button', { name: 'Ďalšia strana' }));
    await waitFor(() => expect(api.getInventoryAuditLogs).toHaveBeenLastCalledWith({ page: 2, limit: 25 }));
    await waitFor(() => expect(currentUrl).toContain('inventoryPage=2'));

    await user.click(screen.getByRole('tab', { name: 'Admin aktivity' }));
    await waitFor(() => expect(api.getActivityLogs).toHaveBeenLastCalledWith({ page: 2, limit: 25 }));
    expect(currentUrl).toContain('activityPage=2');
    expect(currentUrl).toContain('inventoryPage=2');
  });

  it('marks the overview in the navigation even without the last slash of its address', async () => {
    renderAdmin('/panel-svietidla');
    await waitFor(() => expect(within(screen.getByRole('navigation')).getByRole('link', { name: 'Prehľad' }).getAttribute('aria-current')).toBe('page'));
  });

  it('answers an unknown admin address with a way back', async () => {
    renderAdmin('/panel-svietidla/neexistuje');
    expect(await screen.findByRole('heading', { name: 'Stránka neexistuje' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Späť na prehľad' }).getAttribute('href')).toBe('/panel-svietidla/');
  });

  it('supports arrow, Home, and End keyboard navigation across log tabs', async () => {
    const user = userEvent.setup();
    renderAdmin('/panel-svietidla/logs');
    const activity = await screen.findByRole('tab', { name: 'Admin aktivity' });
    activity.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Zmeny inventára' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Zmeny inventára' }));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Importy' }));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Odoslané do AUSEMIO' }));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Admin aktivity' }));
    expect(screen.getByRole('tab', { name: 'Admin aktivity' }).getAttribute('aria-selected')).toBe('true');
  });

  it('persists an explicit admin theme preference and toggles it accessibly', async () => {
    const user = userEvent.setup();
    renderAdmin('/panel-svietidla/');
    const toggle = await screen.findByRole('button', { name: /Prepnúť na tmavý režim|Prepnúť na svetlý režim/ });
    const expected = toggle.getAttribute('aria-label') === 'Prepnúť na tmavý režim' ? 'dark' : 'light';
    await user.click(toggle);
    await waitFor(() => expect(localStorage.getItem('plfr-admin-theme')).toBe(expected));
    expect(document.documentElement.dataset.theme).toBe(expected);
  });

  it('requests inventory sorting on the server for the lamp number', async () => {
    const user = userEvent.setup();
    renderAdmin('/panel-svietidla/street-lights');
    await screen.findByText('P5-SYNTHETIC-31');
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Číslo stožiara, vzostupne' }));
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'inventory_number', sortOrder: 'asc', page: 1 })));
  });

  it('keeps old import, statistics and settings links working by sending them to the merged pages', async () => {
    const statistics = renderAdmin('/panel-svietidla/statistics');
    expect(await screen.findByRole('heading', { name: /Svetelné body \(1\)/ })).toBeTruthy();
    statistics.unmount();

    renderAdmin('/panel-svietidla/import');
    expect(await screen.findByRole('heading', { name: 'Prehľad verejného osvetlenia' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Import svetelných bodov' })).toBeTruthy();
    const navigation = within(screen.getByRole('navigation'));
    expect(navigation.queryByRole('link', { name: 'Import' })).toBeNull();
    expect(navigation.queryByRole('link', { name: 'Štatistiky hlásení' })).toBeNull();
  });

  it('lets the admin switch e-mail verification on from the dashboard', async () => {
    const user = userEvent.setup();
    renderAdmin('/panel-svietidla/');
    const toggle = await screen.findByRole('checkbox', { name: /Overovať e-mail/ }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    await user.click(toggle);
    await waitFor(() => expect(api.setEmailVerificationSetting).toHaveBeenCalledWith(true));
  });

  it('shows operator metadata and automatic notes without citizen text or contact data', async () => {
    api.getFaultReportHistory.mockResolvedValue({
      items: [{
        id: 'history-1', submitted_at: '2026-10-25T10:00:00.000Z', service_code: 2,
        fault_type_code: 'Q1',
        light_point_id: 31, inventory_number: 'P5-SYNTHETIC-31', latitude: 48.7164, longitude: 21.2611,
        // A server that leaked them must still not get them on the screen.
        description: 'private user description', email: 'resident@example.test', phone: 'synthetic-phone',
        automatic_notes: ['2 predchádzajúcich hlásení na evidovanom svietidle #31 za posledné 3 dni.'],
      }],
      total: 1,
    });
    renderAdmin('/panel-svietidla/reports');

    expect(await screen.findByRole('heading', { name: 'Hlásenia porúch' })).toBeTruthy();
    expect(await screen.findByText('2 predchádzajúcich hlásení na evidovanom svietidle #31 za posledné 3 dni.')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Čas' })).toBeTruthy();
    expect(screen.getByText('25. 10. 2026, 11:00:00')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'P5-SYNTHETIC-31' })).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/private user description|resident@example\.test|synthetic-phone/i);
    expect(api.getFaultReportHistory).toHaveBeenCalledWith({ limit: 25, page: 1 });
  });

  it('ignores stale report-history responses after navigating to another page', async () => {
    let navigate: NavigateFunction = () => {};
    const onNavigate = (next: NavigateFunction) => { navigate = next; };
    let resolveFirst!: (value: { items: Array<Record<string, unknown>>; total: number }) => void;
    let resolveSecond!: (value: { items: Array<Record<string, unknown>>; total: number }) => void;
    const firstResponse = new Promise<{ items: Array<Record<string, unknown>>; total: number }>((resolve) => { resolveFirst = resolve; });
    const secondResponse = new Promise<{ items: Array<Record<string, unknown>>; total: number }>((resolve) => { resolveSecond = resolve; });
    api.getFaultReportHistory.mockImplementation(({ page }: { page: number }) => page === 1 ? firstResponse : secondResponse);

    render(
      <MemoryRouter initialEntries={['/panel-svietidla/reports']}>
        <CurrentNavigate onReady={onNavigate} />
        <AdminAuthProvider><AdminApp /></AdminAuthProvider>
      </MemoryRouter>
    );
    await waitFor(() => expect(api.getFaultReportHistory).toHaveBeenCalledWith({ limit: 25, page: 1 }));
    await act(async () => navigate('/panel-svietidla/reports?page=2'));
    await waitFor(() => expect(api.getFaultReportHistory).toHaveBeenCalledWith({ limit: 25, page: 2 }));

    const report = (id: string, faultType: string) => ({
      id, submitted_at: '2026-10-25T10:00:00.000Z', service_code: 2,
      fault_type_code: faultType,
      light_point_id: null, latitude: null, longitude: null, automatic_notes: [],
    });
    await act(async () => resolveFirst({ items: [report('old', 'Q-STALE')], total: 0 }));
    expect(screen.getByRole('status').textContent).toContain('Načítavam hlásenia');
    expect(screen.queryByText('Q-STALE')).toBeNull();

    await act(async () => resolveSecond({ items: [report('current', 'Q-CURRENT')], total: 51 }));
    expect(await screen.findByText('Q-CURRENT')).toBeTruthy();
    expect(screen.queryByText('Q-STALE')).toBeNull();
    expect(screen.getByLabelText('Stránkovanie').textContent).toContain('Strana 2 z 3');
  });
});
