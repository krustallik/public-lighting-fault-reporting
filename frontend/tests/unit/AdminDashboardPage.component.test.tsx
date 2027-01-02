// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach } from 'vitest';
import type { FaultReportHistoryRow } from '@admin/types/admin';
import { AdminDashboardPage } from '@admin/pages/AdminDashboardPage/AdminDashboardPage';

const { getDashboardOverview, getContactVerificationSettings } = vi.hoisted(() => ({
  getDashboardOverview: vi.fn(),
  getContactVerificationSettings: vi.fn(),
}));
vi.mock('@admin/services/adminApi', () => ({
  adminApi: { getDashboardOverview, getContactVerificationSettings },
}));

afterEach(cleanup);

beforeEach(() => {
  getDashboardOverview.mockResolvedValue({
    inventoryTotal: 255,
    reports24h: 2,
    reports7d: 6,
    reports30d: 12,
    recent: [],
  });
  getContactVerificationSettings.mockResolvedValue({
    email: { enabled: true, configured: true, health: { works: true, from: 'noreply@example.test', error: null } },
    phone: {
      enabled: false,
      configured: true,
      health: { works: true, balance: 0.5, currency: 'EUR', from: 'Kosice', error: null },
    },
  });
});

describe('AdminDashboardPage', () => {
  it('presents actual dashboard metrics and supported destinations', async () => {
    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Prehľad verejného osvetlenia' })).toBeTruthy();
    expect((await screen.findByRole('link', { name: /^Svetelné body/ })).getAttribute('href')).toBe('/street-lights');
    expect(screen.queryByRole('link', { name: 'Import údajov' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Štatistiky hlásení' })).toBeNull();
    for (const [name, period] of [
      ['24 hodín', '24h'],
      ['7 dní', '7d'],
      ['30 dní', '30d'],
    ]) {
      expect(screen.getByRole('link', { name: new RegExp(`^Hlásenia za ${name}`) }).getAttribute('href')).toBe(
        `/reports?period=${period}`,
      );
    }
    await waitFor(() => expect(screen.getByText('255')).toBeTruthy());
    expect(screen.getByText('Zatiaľ bez hlásení')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Export/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Import svetelných bodov' })).toBeTruthy();
    expect(await screen.findByRole('checkbox', { name: /Overovať e-mail/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Overovať telefónne číslo/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Odosielanie do AUSEMIO' })).toBeNull();
  });

  it('renders inventory, custom-coordinate and manual locations without exposing public details', async () => {
    const row = (overrides: Partial<FaultReportHistoryRow>): FaultReportHistoryRow => ({
      id: crypto.randomUUID(),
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
    });
    getDashboardOverview.mockResolvedValueOnce({
      inventoryTotal: 3,
      reports24h: 1,
      reports7d: 2,
      reports30d: 3,
      recent: [
        row({ id: 'history-light', light_point_id: 269, inventory_number: '20557' }),
        row({ id: 'history-deleted', light_point_id: 270 }),
        row({ id: 'history-coordinates', latitude: 48.123456, longitude: 21.987654, fault_type_code: null }),
        row({ id: 'history-manual', automatic_notes: ['Predchádzajúce hlásenie: 1.'] }),
      ],
    });

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>,
    );

    expect((await screen.findByRole('link', { name: '20557' })).getAttribute('href')).toBe('/street-lights/269');
    expect(screen.getByText('Odstránený bod (ID 270)')).toBeTruthy();
    expect(screen.getByText('48.12346, 21.98765')).toBeTruthy();
    expect(screen.getByText('Miesto zadané ručne')).toBeTruthy();
    expect(screen.getByText('Predchádzajúce hlásenie: 1.')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.queryByText(/email|phone|опис/i)).toBeNull();
    // Reports carry no locality any more, so the table has no locality column.
    expect(screen.queryByRole('columnheader', { name: 'Lokalita' })).toBeNull();
  });

  it.each([
    [new Error('Dashboard temporarily unavailable'), 'Dashboard temporarily unavailable'],
    [{ status: 503 }, 'Prehľad sa nepodarilo načítať'],
  ])('shows a safe dashboard error for failed API responses', async (failure, message) => {
    getDashboardOverview.mockRejectedValueOnce(failure);
    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>,
    );
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(screen.queryByLabelText('Súhrnné údaje')).toBeNull();
    expect(screen.getByRole('button', { name: 'Skúsiť znova' })).toBeTruthy();
  });

  it('keeps the loading status until the overview request settles', async () => {
    let resolve!: (value: {
      inventoryTotal: number;
      reports24h: number;
      reports7d: number;
      reports30d: number;
      recent: [];
    }) => void;
    getDashboardOverview.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('status').textContent).toContain('Načítavam prehľad');
    resolve({ inventoryTotal: 0, reports24h: 0, reports7d: 0, reports30d: 0, recent: [] });
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });
});
