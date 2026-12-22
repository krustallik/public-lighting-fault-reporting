// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AdminStreetLightDetailPage } from '@admin/pages/AdminStreetLightDetailPage/AdminStreetLightDetailPage';

const { api } = vi.hoisted(() => ({ api: {
  getStreetLight: vi.fn(), deleteStreetLight: vi.fn(),
} }));
vi.mock('@admin/services/adminApi', () => ({ adminApi: api }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

const light = {
  id: 19, inventory_number: 'SYN-LP-19',
  latitude: '48.7164', longitude: '21.2611',
  created_at: '2026-10-01T10:00:00.000Z', updated_at: '2026-10-01T10:00:00.000Z',
};

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="Aktuálna URL">{location.pathname}</output>;
}

function renderDetail(path = '/panel-svietidla/street-lights/19') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Routes>
        <Route path="/panel-svietidla/street-lights" element={<p>Zoznam svetelných bodov</p>} />
        <Route path="/panel-svietidla/street-lights/:id" element={<AdminStreetLightDetailPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('AdminStreetLightDetailPage', () => {
  beforeEach(() => {
    api.getStreetLight.mockResolvedValue(light);
    api.deleteStreetLight.mockResolvedValue(undefined);
  });

  it('shows the loaded lamp number and coordinates', async () => {
    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Svetelný bod SYN-LP-19' })).toBeTruthy();
    expect(screen.getByText('SYN-LP-19')).toBeTruthy();
    expect(screen.getByText('48.7164, 21.2611')).toBeTruthy();
    expect(api.getStreetLight).toHaveBeenCalledWith(19);
  });

  it('shows the thrown error message when loading fails', async () => {
    api.getStreetLight.mockRejectedValue(new Error('Svetelný bod neexistuje'));
    renderDetail();

    expect(await screen.findByText('Svetelný bod neexistuje')).toBeTruthy();
  });

  it('shows a generic load message when the failure is not an Error', async () => {
    api.getStreetLight.mockRejectedValue('network down');
    renderDetail();

    expect(await screen.findByText('Načítanie zlyhalo')).toBeTruthy();
  });

  it('does not delete when the operator cancels the confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole('button', { name: 'Zmazať' }));

    expect(window.confirm).toHaveBeenCalledWith('Naozaj zmazať svetelný bod SYN-LP-19? Túto zmenu nemožno vrátiť.');
    expect(api.deleteStreetLight).not.toHaveBeenCalled();
  });

  it('deletes after confirmation and returns to the lamp list', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole('button', { name: 'Zmazať' }));

    expect(api.deleteStreetLight).toHaveBeenCalledWith(19);
    expect(await screen.findByText('Zoznam svetelných bodov')).toBeTruthy();
  });

  it('shows the thrown error message when deleting fails', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    api.deleteStreetLight.mockRejectedValue(new Error('Bod je použitý v hláseniach'));
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole('button', { name: 'Zmazať' }));

    expect(await screen.findByText('Bod je použitý v hláseniach')).toBeTruthy();
  });

  it('shows a generic delete message when the failure is not an Error', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    api.deleteStreetLight.mockRejectedValue('timeout');
    const user = userEvent.setup();
    renderDetail();

    await user.click(await screen.findByRole('button', { name: 'Zmazať' }));

    expect(await screen.findByText('Zmazanie zlyhalo')).toBeTruthy();
  });
});
