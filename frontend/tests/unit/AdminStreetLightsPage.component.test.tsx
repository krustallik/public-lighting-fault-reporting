// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { AdminStreetLightRow } from '@admin/types/admin';
import { AdminStreetLightsPage } from '@admin/pages/AdminStreetLightsPage/AdminStreetLightsPage';

const { api } = vi.hoisted(() => ({ api: {
  listStreetLights: vi.fn(), exportStreetLights: vi.fn(),
} }));
vi.mock('@admin/services/adminApi', () => ({ adminApi: api }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

function row(overrides: Partial<AdminStreetLightRow> = {}): AdminStreetLightRow {
  return {
    id: 11, inventory_number: 'LP-11', latitude: '48.72', longitude: '21.25',
    created_at: '2026-10-01T00:00:00.000Z', updated_at: '2026-10-01T00:00:00.000Z', ...overrides,
  };
}

function CurrentUrl() {
  const location = useLocation();
  return <output aria-label="Aktuálna URL">{location.search}</output>;
}

function renderInventory(path = '/panel-svietidla/svietidla') {
  return render(<MemoryRouter initialEntries={[path]}><CurrentUrl /><AdminStreetLightsPage /></MemoryRouter>);
}

function page(items: AdminStreetLightRow[] = [row()], total = items.length, totalPages = 1) {
  return { items, pagination: { page: 1, limit: 25, total, totalPages } };
}

describe('AdminStreetLightsPage', () => {
  beforeEach(() => {
    api.listStreetLights.mockResolvedValue(page());
    api.exportStreetLights.mockResolvedValue(undefined);
  });

  it('renders only the lamp ID and coordinates with detail links', async () => {
    api.listStreetLights.mockResolvedValueOnce(page([row(), row({ id: 12, inventory_number: 'SOL 001, Aténska', latitude: '48.7', longitude: '21.3' })], 2));
    renderInventory();

    expect(await screen.findByRole('heading', { name: 'Svetelné body (2)' })).toBeTruthy();
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent?.replace(/[▲▼↑↓↕]/g, '').trim());
    expect(headers).toEqual(['ID', 'Číslo stožiara', 'Šírka', 'Dĺžka', 'Hlásenia', 'Posledné hlásenie', 'Akcie']);
    const firstRow = screen.getByText('LP-11').closest('tr');
    expect(firstRow?.textContent).toContain('48.72');
    expect(firstRow?.textContent).toContain('21.25');
    expect(firstRow?.querySelector('a[href$="/11"]')?.textContent).toBe('Detail');
    expect(firstRow?.querySelector('a[href$="/11/edit"]')?.textContent).toBe('Upraviť');
    expect(screen.getByText('SOL 001, Aténska')).toBeTruthy();
    // Only the report period and the (phone-only) sort selector remain; no status, type or district filters.
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(api.listStreetLights).toHaveBeenCalledWith(expect.not.objectContaining({ status: expect.anything() }));
  });

  it('debounces and normalizes search, resets the page, and sends server sort parameters', async () => {
    api.listStreetLights.mockResolvedValue(page([], 0));
    const user = userEvent.setup();
    renderInventory('/panel-svietidla/svietidla?page=3');
    await screen.findByText(/Pre zadaný výber/);
    await user.type(screen.getByRole('searchbox', { name: 'Hľadať svetelný bod' }), '  LP-22  ');
    await waitFor(() => expect(screen.getByLabelText('Aktuálna URL').textContent).toContain('search=LP-22'));
    expect(screen.getByLabelText('Aktuálna URL').textContent).not.toContain('page=');
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'LP-22' })));
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Číslo stožiara, vzostupne' }));
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'inventory_number', sortOrder: 'asc' })));
  });

  it('normalizes invalid URL sorting and resets the search filter', async () => {
    const user = userEvent.setup();
    renderInventory('/panel-svietidla/svietidla?sortBy=address&sortOrder=sideways&search=LP-3');
    await screen.findByRole('heading', { name: /Svetelné body/ });
    expect(api.listStreetLights).toHaveBeenCalledWith(expect.objectContaining({ sortBy: 'id', sortOrder: 'asc', search: 'LP-3' }));
    await user.click(screen.getByRole('button', { name: 'Vymazať filtre' }));
    await waitFor(() => expect(screen.getByLabelText('Aktuálna URL').textContent).toBe('?sortBy=address&sortOrder=sideways'));
    expect((screen.getByRole('button', { name: 'Vymazať filtre' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('toggles an existing descending sort back to ascending and clears the search', async () => {
    const user = userEvent.setup();
    renderInventory('/panel-svietidla/svietidla?search=LP-9&sortBy=inventory_number&sortOrder=desc&page=2');
    await screen.findByText('LP-11');
    expect(api.listStreetLights).toHaveBeenCalledWith(expect.objectContaining({
      search: 'LP-9', sortBy: 'inventory_number', sortOrder: 'desc', page: 2,
    }));
    await user.click(screen.getByRole('button', { name: 'Zmeniť zoradenie Číslo stožiara na vzostupné' }));
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ sortOrder: 'asc' })));
    await user.clear(screen.getByRole('searchbox', { name: 'Hľadať svetelný bod' }));
    await waitFor(() => expect(screen.getByLabelText('Aktuálna URL').textContent).not.toContain('search='));
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ search: '' })));
  });

  it('shows loading, a bounded list error, and an empty state', async () => {
    let resolveRows!: (value: ReturnType<typeof page>) => void;
    api.listStreetLights.mockImplementationOnce(() => new Promise((resolve) => { resolveRows = resolve; }));
    renderInventory();
    expect(screen.getByText('Načítavam svetelné body…')).toBeTruthy();
    resolveRows(page([], 0));
    expect(await screen.findByText(/Pre zadaný výber sa nenašli/)).toBeTruthy();

    cleanup();
    api.listStreetLights.mockRejectedValueOnce(new Error('inventory unavailable'));
    renderInventory();
    expect((await screen.findByRole('alert')).textContent).toContain('inventory unavailable');
  });

  it('shows the report count and last report of each lamp for the chosen period', async () => {
    api.listStreetLights.mockResolvedValue(page([
      row({ report_count: 3, last_report: '2026-10-30T16:04:00.000Z' }),
      row({ id: 12, inventory_number: 'LP-12', report_count: 0, last_report: null }),
    ], 2));
    const user = userEvent.setup();
    renderInventory();
    const first = (await screen.findByText('LP-11')).closest('tr')!;
    expect(first.querySelector('td[data-label="Hlásenia"]')?.textContent).toBe('3');
    expect(first.querySelector('td[data-label="Posledné hlásenie"]')?.textContent).toContain('2026');
    const second = screen.getByText('LP-12').closest('tr')!;
    expect(second.querySelector('td[data-label="Hlásenia"]')?.textContent).toBe('0');
    expect(second.querySelector('td[data-label="Posledné hlásenie"]')?.textContent).toBe('—');
    expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ period: '30d' }));

    await user.selectOptions(screen.getByRole('combobox', { name: 'Obdobie hlásení' }), '7d');
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ period: '7d', page: 1 })));
    expect(screen.getByLabelText('Aktuálna URL').textContent).toBe('?period=7d');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Obdobie hlásení' }), '30d');
    await waitFor(() => expect(screen.getByLabelText('Aktuálna URL').textContent).toBe(''));
    await user.click(screen.getByRole('button', { name: 'Zoradiť podľa Hlásenia, vzostupne' }));
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'report_count', sortOrder: 'asc' })));
  });

  it('ignores an unknown period in the URL and offers the phone sort selector', async () => {
    const user = userEvent.setup();
    renderInventory('/panel-svietidla/svietidla?period=1y');
    await screen.findByText('LP-11');
    expect(api.listStreetLights).toHaveBeenCalledWith(expect.objectContaining({ period: '30d' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Zoradiť' }), 'report_count:desc');
    await waitFor(() => expect(api.listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'report_count', sortOrder: 'desc' })));
  });

  it('keeps the table and pagination mounted while the next page loads', async () => {
    api.listStreetLights.mockResolvedValueOnce(page([row()], 60, 3));
    const user = userEvent.setup();
    renderInventory();
    await screen.findByText('LP-11');
    const table = screen.getByRole('table');
    let resolveNext!: (value: ReturnType<typeof page>) => void;
    api.listStreetLights.mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
    await user.click(screen.getByRole('button', { name: 'Ďalšia strana' }));
    expect(await screen.findByText('Načítavam svetelné body…')).toBeTruthy();
    // Nothing is torn down: same table element, old rows still visible, pagination still there.
    expect(screen.getByRole('table')).toBe(table);
    expect(screen.getByText('LP-11')).toBeTruthy();
    expect(table.parentElement?.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Stránkovanie' })).toBeTruthy();
    resolveNext(page([row({ id: 40, inventory_number: 'LP-40' })], 60, 3));
    expect(await screen.findByText('LP-40')).toBeTruthy();
    expect(screen.getByRole('table')).toBe(table);
    expect(table.parentElement?.getAttribute('aria-busy')).toBe('false');
  });

  it('exports the current normalized search from one menu and reports export errors without losing the list', async () => {
    const user = userEvent.setup();
    renderInventory('/panel-svietidla/svietidla?search=%20LP-9%20');
    await screen.findByText('LP-11');
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    const exportButton = () => screen.getByRole('button', { name: /^Export/ });
    await user.click(exportButton());
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['CSV', 'JSON', 'GeoJSON']);
    await user.click(screen.getByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(api.exportStreetLights).toHaveBeenCalledWith('csv', { search: 'LP-9' }));
    expect(screen.queryByRole('menu')).toBeNull();
    api.exportStreetLights.mockRejectedValueOnce(new Error('export unavailable'));
    await user.click(exportButton());
    await user.click(screen.getByRole('menuitem', { name: 'JSON' }));
    expect(await screen.findByText('export unavailable')).toBeTruthy();
    expect(screen.getByText('LP-11')).toBeTruthy();
    api.exportStreetLights.mockRejectedValueOnce({ internal: 'private' });
    await user.click(exportButton());
    await user.click(screen.getByRole('menuitem', { name: 'CSV' }));
    expect(await screen.findByText('Export zlyhal')).toBeTruthy();
    await user.click(exportButton());
    await user.click(screen.getByRole('menuitem', { name: 'GeoJSON' }));
    expect(api.exportStreetLights).toHaveBeenLastCalledWith('geojson', expect.any(Object));
  });

  it('closes the export menu with Escape or a click outside', async () => {
    const user = userEvent.setup();
    renderInventory();
    await screen.findByText('LP-11');
    await user.click(screen.getByRole('button', { name: /^Export/ }));
    expect(screen.getByRole('menu')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Export/ }));
    await user.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
