// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { FaultReportHistoryRow } from '@admin/types/admin';
import { AdminFaultReportsPage } from '@admin/pages/AdminFaultReportsPage/AdminFaultReportsPage';

const { getFaultReportHistory, listStreetLights } = vi.hoisted(() => ({
  getFaultReportHistory: vi.fn(),
  listStreetLights: vi.fn(),
}));
vi.mock('@admin/services/adminApi', () => ({ adminApi: { getFaultReportHistory, listStreetLights } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function report(overrides: Partial<FaultReportHistoryRow> = {}): FaultReportHistoryRow {
  return {
    id: 'report-default',
    submitted_at: '2026-10-30T16:04:00.000Z',
    service_code: 2,
    fault_type_code: 'Q1',
    light_point_id: null,
    inventory_number: null,
    latitude: null,
    longitude: null,
    automatic_notes: [],
    delivery_status: null,
    delivery_code: null,
    ...overrides,
  };
}

function CurrentUrl() {
  const location = useLocation();
  return <output aria-label="Aktuálna URL">{location.search}</output>;
}

function renderReports(path = '/reports') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CurrentUrl />
      <AdminFaultReportsPage />
    </MemoryRouter>,
  );
}

describe('AdminFaultReportsPage', () => {
  beforeEach(() => {
    getFaultReportHistory.mockResolvedValue({ items: [], total: 0 });
    listStreetLights.mockResolvedValue({ items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } });
  });

  it('marks a report the city has not confirmed, with the code to look it up', async () => {
    getFaultReportHistory.mockResolvedValueOnce({
      items: [
        report({
          id: 'open',
          delivery_status: 'unconfirmed',
          delivery_code: '7F3A-21',
          automatic_notes: ['Predchádzajúce hlásenie: 1.'],
        }),
        report({ id: 'sent', delivery_status: 'sent', delivery_code: '0B11-C4' }),
        report({ id: 'stored' }),
      ],
      total: 3,
    });
    renderReports();
    await screen.findByText('Mesto nepotvrdilo prijatie. Overte v AUSEMIO, kód 7F3A-21.');
    const notes = [...document.querySelectorAll('td[data-label="Poznámka pre operátora"]')].map(
      (cell) => cell.textContent,
    );
    expect(notes).toEqual([
      'Mesto nepotvrdilo prijatie. Overte v AUSEMIO, kód 7F3A-21. Predchádzajúce hlásenie: 1.',
      'Odoslané do AUSEMIO, kód 0B11-C4.',
      '—',
    ]);
  });

  it('shows readable fault-type names instead of the AUSEMIO codes', async () => {
    getFaultReportHistory.mockResolvedValueOnce({
      total: 2,
      items: [report({ id: 'q1', fault_type_code: 'Q1' }), report({ id: 'q10', fault_type_code: 'Q10' })],
    });
    renderReports();
    expect(await screen.findByText('Svietidlo sa rozsvieti a po určitom čase zhasne')).toBeTruthy();
    expect(screen.getByText('Krivý alebo nahnutý stožiar / výložník / svietidlo')).toBeTruthy();
    expect(screen.queryByText('Q1')).toBeNull();
    expect(screen.queryByText('Q10')).toBeNull();
  });

  it('lists the lamps with the most reports for the chosen period above the history', async () => {
    listStreetLights.mockResolvedValueOnce({
      items: [
        {
          id: 7,
          inventory_number: '20557',
          latitude: '48.7',
          longitude: '21.2',
          created_at: '',
          updated_at: '',
          report_count: 3,
          last_report: '2026-10-30T16:04:00.000Z',
        },
      ],
      pagination: { page: 1, limit: 10, total: 23, totalPages: 3 },
    });
    const user = userEvent.setup();
    renderReports();
    expect(await screen.findByRole('heading', { name: 'Svetelné body s hláseniami' })).toBeTruthy();
    expect(listStreetLights).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sortBy: 'report_count',
        sortOrder: 'desc',
        period: '30d',
        reportedOnly: true,
        page: 1,
        limit: 10,
      }),
    );
    const lampRow = (await screen.findByText('20557')).closest('tr')!;
    expect(lampRow.querySelector('td[data-label="Hlásenia"]')?.textContent).toBe('3');
    expect(screen.getByRole('link', { name: '20557' }).getAttribute('href')).toContain('/street-lights/7');

    // Its page switch moves this table only; the history below stays where it is.
    const historyLoads = getFaultReportHistory.mock.calls.length;
    listStreetLights.mockResolvedValueOnce({
      items: [
        {
          id: 9,
          inventory_number: '20600',
          latitude: '48.7',
          longitude: '21.2',
          created_at: '',
          updated_at: '',
          report_count: 1,
          last_report: null,
        },
      ],
      pagination: { page: 3, limit: 10, total: 23, totalPages: 3 },
    });
    const pages = within(screen.getByRole('navigation', { name: 'Stránkovanie svetelných bodov' }));
    expect(pages.getByText('Strana 1 z 3 · 23 záznamov')).toBeTruthy();
    await user.click(pages.getByRole('button', { name: 'Posledná strana' }));
    expect(await screen.findByRole('link', { name: '20600' })).toBeTruthy();
    expect(listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3, period: '30d' }));
    expect(getFaultReportHistory.mock.calls.length).toBe(historyLoads);

    listStreetLights.mockResolvedValue({ items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Obdobie' }), '7d');
    await waitFor(() =>
      expect(listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ period: '7d', page: 1 })),
    );
    expect(await screen.findByText('V zvolenom období neboli nahlásené žiadne svetelné body.')).toBeTruthy();
  });

  it.each(['24h', '7d', '30d'])('opens with the period %s from the address', async (period) => {
    renderReports(`/reports?period=${period}`);
    expect(((await screen.findByRole('combobox', { name: 'Obdobie' })) as HTMLSelectElement).value).toBe(period);
    expect(listStreetLights).toHaveBeenLastCalledWith(expect.objectContaining({ period }));
  });

  it('says it is loading, then why the lamps did not load, and loads them on another try', async () => {
    let refuse!: (cause: Error) => void;
    listStreetLights.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
    );
    const user = userEvent.setup();
    renderReports();
    expect(screen.getByText('Načítavam svetelné body…')).toBeTruthy();
    expect(screen.queryByText('V zvolenom období neboli nahlásené žiadne svetelné body.')).toBeNull();

    refuse(new Error('Server neodpovedá.'));
    expect((await screen.findByRole('alert')).textContent).toBe('Server neodpovedá.');
    expect(screen.queryByText('Načítavam svetelné body…')).toBeNull();
    expect(screen.queryByText('V zvolenom období neboli nahlásené žiadne svetelné body.')).toBeNull();

    listStreetLights.mockResolvedValueOnce({
      items: [
        {
          id: 7,
          inventory_number: '20557',
          latitude: '48.7',
          longitude: '21.2',
          created_at: '',
          updated_at: '',
          report_count: 3,
          last_report: null,
        },
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });
    await user.click(screen.getByRole('button', { name: 'Skúsiť znova' }));
    expect(await screen.findByRole('link', { name: '20557' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores the lamps of an earlier period that arrive after those of the chosen one', async () => {
    const answers: Array<(number: string) => void> = [];
    listStreetLights.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push((number) =>
            resolve({
              items: [
                {
                  id: 1,
                  inventory_number: number,
                  latitude: '48.7',
                  longitude: '21.2',
                  created_at: '',
                  updated_at: '',
                  report_count: 1,
                  last_report: null,
                },
              ],
              pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            }),
          );
        }),
    );
    const user = userEvent.setup();
    renderReports();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Obdobie' }), '7d');
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]('NEW'));
    await act(async () => answers[0]('OLD'));
    expect(screen.getByRole('link', { name: 'NEW' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'OLD' })).toBeNull();
  });

  it('formats lamp, legacy coordinate and legacy manual locations and operator notes', async () => {
    getFaultReportHistory.mockResolvedValueOnce({
      total: 4,
      items: [
        report({ id: 'light', light_point_id: 269, inventory_number: '20557', latitude: 48.7164, longitude: 21.2611 }),
        report({ id: 'legacy-manual', fault_type_code: null }),
        report({
          id: 'legacy-coordinates',
          latitude: 48.123456,
          longitude: 21.987654,
          automatic_notes: ['Len pre tento bod.'],
        }),
        report({ id: 'legacy-custom', latitude: 48.5, longitude: 21.25 }),
      ],
    });
    renderReports();

    expect(await screen.findByRole('link', { name: '20557' })).toBeTruthy();
    expect(screen.getByText('Miesto zadané ručne')).toBeTruthy();
    expect(screen.getByText('48.12346, 21.98765')).toBeTruthy();
    expect(screen.getByText('48.50000, 21.25000')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: /Lokalita|Blok/ })).toBeNull();
    expect(screen.getByText('Len pre tento bod.')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText(/resident@example|phone|private description/i)).toBeNull();
    expect(screen.getByText(/Strana 1 z 1/)).toBeTruthy();
  });

  it('normalizes an out-of-range URL page and fetches only the bounded page', async () => {
    getFaultReportHistory.mockResolvedValue({ items: [], total: 26 });
    renderReports('/reports?page=9');

    await waitFor(() => expect(getFaultReportHistory).toHaveBeenLastCalledWith({ limit: 25, page: 2 }));
    expect(screen.getByLabelText('Aktuálna URL').textContent).toBe('?page=2');
    expect(screen.getByText(/Strana 2 z 2/)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Prvá strana' }).hasAttribute('disabled')).toBe(false),
    );
  });

  it.each([
    [new Error('History service unavailable'), 'History service unavailable'],
    [{ status: 503 }, 'Hlásenia sa nepodarilo načítať.'],
  ])('shows a bounded API error and retries without reloading the whole page', async (failure, message) => {
    getFaultReportHistory.mockRejectedValueOnce(failure);
    const user = userEvent.setup();
    renderReports();
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    const initialCalls = getFaultReportHistory.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Skúsiť znova' }));
    await waitFor(() => expect(getFaultReportHistory.mock.calls.length).toBeGreaterThan(initialCalls));
    expect(getFaultReportHistory).toHaveBeenLastCalledWith({ limit: 25, page: 1 });
    expect(await screen.findByText('Nie sú evidované žiadne hlásenia.')).toBeTruthy();
  });

  it('navigates to the requested page through the accessible pagination controls', async () => {
    getFaultReportHistory.mockImplementation((options: { page?: number } = {}) =>
      Promise.resolve({ items: [], total: 55, page: options.page ?? 1 }),
    );
    const user = userEvent.setup();
    renderReports();
    await screen.findByText(/Strana 1 z 3/);
    await user.click(screen.getByRole('button', { name: 'Ďalšia strana' }));
    await waitFor(() => expect(getFaultReportHistory).toHaveBeenLastCalledWith({ limit: 25, page: 2 }));
    expect(screen.getByLabelText('Aktuálna URL').textContent).toBe('?page=2');
  });
});
