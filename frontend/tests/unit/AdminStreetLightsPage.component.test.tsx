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
    expect(headers).toEqual(['ID', 'Číslo stožiara', 'Šírka', 'Dĺžka', 'Akcie']);
    const firstRow = screen.getByText('LP-11').closest('tr');
    expect(firstRow?.textContent).toContain('48.72');
    expect(firstRow?.textContent).toContain('21.25');
    expect(firstRow?.querySelector('a[href$="/11"]')?.textContent).toBe('Detail');
    expect(firstRow?.querySelector('a[href$="/11/edit"]')?.textContent).toBe('Upraviť');
    expect(screen.getByText('SOL 001, Aténska')).toBeTruthy();
    // No status, type, district or address filters remain.
    expect(screen.queryByRole('combobox')).toBeNull();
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

  it('exports the current normalized search and reports export errors without losing the list', async () => {
    const user = userEvent.setup();
    renderInventory('/panel-svietidla/svietidla?search=%20LP-9%20');
    await screen.findByText('LP-11');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(api.exportStreetLights).toHaveBeenCalledWith('csv', { search: 'LP-9' }));
    api.exportStreetLights.mockRejectedValueOnce(new Error('export unavailable'));
    await user.click(screen.getByRole('button', { name: 'Export JSON' }));
    expect(await screen.findByText('export unavailable')).toBeTruthy();
    expect(screen.getByText('LP-11')).toBeTruthy();
    api.exportStreetLights.mockRejectedValueOnce({ internal: 'private' });
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('Export zlyhal')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Export GeoJSON' }));
    expect(api.exportStreetLights).toHaveBeenLastCalledWith('geojson', expect.any(Object));
  });
});
