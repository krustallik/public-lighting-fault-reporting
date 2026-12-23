// @vitest-environment jsdom
import { answerTiles, resizeMap, tiles } from './support/leafletInJsdom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { LightPoint } from '@/types/lightPoint';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';
import { LightPointsMap } from '@/components/LightPointsMap/LightPointsMap';
import { getReportFormMessages } from '@/i18n/reportFormMessages';

const mocks = vi.hoisted(() => ({ getLightPoints: vi.fn(), setColorScheme: vi.fn() }));

vi.mock('@/hooks/usePrefersColorScheme', () => ({
  usePrefersColorScheme: () => ['light', mocks.setColorScheme],
}));
vi.mock('@/services/lightPointsApi', () => ({ getLightPoints: mocks.getLightPoints }));

const moveMap = vi.spyOn(L.Map.prototype, 'setView');
const lampMarker = (number: string) => screen.findByRole('button', { name: new RegExp(`: ${number}\\.`) });

const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
let geoSuccess: PositionCallback | undefined;

const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');

function setPermission(state: PermissionState) {
  Object.defineProperty(navigator, 'permissions', {
    configurable: true,
    value: { query: vi.fn(() => Promise.resolve({ state })) },
  });
}

function setGeolocation(implementation: Geolocation['getCurrentPosition'] | undefined) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: implementation ? { getCurrentPosition: implementation } : undefined,
  });
}

function syntheticPoint(id = 1, inventoryNumber = 'SYNTHETIC-1'): LightPoint {
  return { id, inventory_number: inventoryNumber, latitude: 48.71, longitude: 21.26 };
}

function position(latitude = 48.7, longitude = 21.25): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy: 15,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp: 1_791_200_000_000,
    toJSON: () => ({}),
  };
}

function ReportProbe() {
  const location = useLocation();
  return (
    <output aria-label="Report navigation">
      {JSON.stringify({ pathname: location.pathname, search: location.search, state: location.state })}
    </output>
  );
}

function MapTestRouter() {
  return (
    <ReportFormLocaleProvider>
      <MemoryRouter initialEntries={['/map']}>
        <Routes>
          <Route path="/map" element={<LightPointsMap />} />
          <Route path="/report" element={<ReportProbe />} />
        </Routes>
      </MemoryRouter>
    </ReportFormLocaleProvider>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  resizeMap(800, 600);
  moveMap.mockClear();
  mocks.getLightPoints.mockReset();
  mocks.setColorScheme.mockReset();
  mocks.getLightPoints.mockResolvedValue([syntheticPoint()]);
  geoSuccess = undefined;
  setPermission('granted');
  setGeolocation((success) => {
    geoSuccess = success;
  });
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  if (originalGeolocation) {
    Object.defineProperty(navigator, 'geolocation', originalGeolocation);
  } else {
    Reflect.deleteProperty(navigator, 'geolocation');
  }
  if (originalPermissions) {
    Object.defineProperty(navigator, 'permissions', originalPermissions);
  } else {
    Reflect.deleteProperty(navigator, 'permissions');
  }
});
describe('map-first lamp selection', () => {
  const skMap = getReportFormMessages('sk').map;

  function reportRoute() {
    return JSON.parse(screen.getByLabelText('Report navigation').textContent ?? '{}');
  }

  it('keeps the map usable when some tiles fail', () => {
    render(<MapTestRouter />);
    answerTiles((index) => (index === 0 ? 'load' : 'error'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('map-controls-bottom')).not.toBeNull();
  });

  it('shows every lamp from the list with no status filtering and only one action per lamp', async () => {
    mocks.getLightPoints.mockResolvedValue([
      syntheticPoint(1, '20557'),
      syntheticPoint(2, 'SOL 001, Aténska'),
      syntheticPoint(3, '3'),
    ]);
    render(<MapTestRouter />);

    await waitFor(() => expect(document.querySelector('.marker-cluster')?.textContent).toBe('3'));
    expect(screen.getByRole('region', { name: skMap.regionLabel })).not.toBeNull();
    expect(screen.getByText(skMap.hint)).not.toBeNull();
    expect(screen.queryByText(/vlastné miesto|own place|custom/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /bez výberu bodu|without selecting/i })).toBeNull();
    expect(document.querySelector('.device-location-marker')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('list', { name: /svetelné body/i })).toBeNull();
    const recenter = screen.getByRole('button', { name: skMap.recenterShortLabel });
    expect(recenter.className).toContain('recenterButton');
  });

  it('selecting a lamp goes straight to the report form with only the lamp id', async () => {
    const user = userEvent.setup();
    mocks.getLightPoints.mockResolvedValue([syntheticPoint(7, '20557')]);
    render(<MapTestRouter />);
    fireEvent.click(await lampMarker('20557'));
    await user.click(await screen.findByRole('button', { name: skMap.choosePoint }));

    const route = reportRoute();
    expect(route.pathname).toBe('/report');
    expect(route.search).toBe('');
    expect(route.state.reportTarget).toEqual({ kind: 'light-point', lightPointId: 7 });
  });

  it('shows the device position but never as a report target and does not recenter on its own', async () => {
    render(<MapTestRouter />);
    await waitFor(() => expect(geoSuccess).toBeDefined());
    moveMap.mockClear();
    await act(async () => geoSuccess?.(position()));

    expect(moveMap).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.device-location-marker')).toHaveLength(1);
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });

  it('re-centers the viewport only, without choosing a target', async () => {
    const user = userEvent.setup();
    render(<MapTestRouter />);
    await waitFor(() => expect(geoSuccess).toBeDefined());
    await act(async () => geoSuccess?.(position(48.7164, 21.2611)));

    const recenter = screen.getByRole('button', { name: skMap.recenterShortLabel }) as HTMLButtonElement;
    expect(recenter.disabled).toBe(false);
    await user.click(recenter);

    expect(moveMap).toHaveBeenCalledWith([48.7164, 21.2611], 16, expect.objectContaining({ animate: false }));
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });

  it('does not ask or complain on entry when location was not allowed yet, and only asks after a tap', async () => {
    setPermission('prompt');
    let calls = 0;
    setGeolocation((success) => {
      calls += 1;
      geoSuccess = success;
    });
    const user = userEvent.setup();
    render(<MapTestRouter />);

    const recenter = (await screen.findByRole('button', { name: skMap.recenterShortLabel })) as HTMLButtonElement;
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls).toBe(0);
    expect(recenter.disabled).toBe(false);
    expect(recenter.title).toBe(skMap.recenterLabel);
    expect(screen.queryByText(skMap.locationMessages.denied)).toBeNull();

    await user.click(recenter);
    await waitFor(() => expect(calls).toBe(1));
    await act(async () => geoSuccess?.(position(48.72, 21.27)));
    expect(moveMap).toHaveBeenCalledWith([48.72, 21.27], 16, expect.objectContaining({ animate: false }));
    expect(document.querySelectorAll('.device-location-marker')).toHaveLength(1);
  });

  it('says that location is not allowed only after the visitor asked for it', async () => {
    setPermission('denied');
    setGeolocation((_success, error) => {
      error?.({ code: 1, message: 'Synthetic denial' } as GeolocationPositionError);
    });
    const user = userEvent.setup();
    render(<MapTestRouter />);

    const recenter = await screen.findByRole('button', { name: skMap.recenterShortLabel });
    expect(screen.queryByText(skMap.locationMessages.denied)).toBeNull();
    await user.click(recenter);
    expect(await screen.findByText(skMap.locationMessages.denied)).toBeTruthy();
    expect(document.querySelector('.device-location-marker')).toBeNull();
  });

  it('retries device geolocation from the map control after an initial timeout', async () => {
    let retrySuccess: PositionCallback | undefined;
    let calls = 0;
    setGeolocation((success, error) => {
      calls += 1;
      if (calls === 1) {
        error?.({ code: 3, message: 'Synthetic timeout' } as GeolocationPositionError);
      } else {
        retrySuccess = success;
      }
    });
    const user = userEvent.setup();
    render(<MapTestRouter />);

    const recenter = screen.getByRole('button', { name: skMap.recenterShortLabel }) as HTMLButtonElement;
    await waitFor(() => expect(calls).toBe(1));
    await waitFor(() => expect(recenter.disabled).toBe(false));
    expect(recenter.title).toBe(skMap.recenterRetryLabel);

    moveMap.mockClear();
    await user.click(recenter);
    await waitFor(() => expect(calls).toBe(2));
    await act(async () => retrySuccess?.(position(48.72, 21.27)));

    expect(moveMap).toHaveBeenCalledOnce();
    expect(moveMap).toHaveBeenCalledWith([48.72, 21.27], 16, expect.objectContaining({ animate: false }));
    expect(screen.getByRole('status').textContent).toContain(skMap.recenterStatus);
  });

  it('tells the resident when the lamp list cannot be loaded and offers no route to a report', async () => {
    mocks.getLightPoints.mockRejectedValue(new Error('Synthetic API failure'));
    render(<MapTestRouter />);

    const warning = await screen.findByText(skMap.pointsFailure);
    expect(warning.getAttribute('role')).toBe('status');
    expect(document.querySelector('.light-point-marker')).toBeNull();
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });

  describe('when the map itself is unavailable', () => {
    it('lists the lamps when no tile of a batch arrives, and hides the list when the map is back', async () => {
      render(<MapTestRouter />);
      await lampMarker('SYNTHETIC-1');
      expect(screen.queryByRole('heading', { name: skMap.mapUnavailableTitle })).toBeNull();

      act(() => answerTiles(() => 'error'));
      expect(screen.getByRole('heading', { name: skMap.mapUnavailableTitle })).not.toBeNull();
      expect(screen.getByTestId('fallback-known-points')).not.toBeNull();
      expect(screen.queryByTestId('map-controls-bottom')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: skMap.zoomIn }));
      await waitFor(() => expect(tiles().some((tile) => !tile.classList.contains('leaflet-tile-loaded'))).toBe(true));
      act(() => answerTiles(() => 'load'));
      expect(screen.queryByRole('heading', { name: skMap.mapUnavailableTitle })).toBeNull();
    });

    it('lets the resident find a lamp by its number and continue to the report when rendering fails', async () => {
      vi.spyOn(L, 'map').mockImplementationOnce(() => {
        throw new Error('Synthetic map failure');
      });
      mocks.getLightPoints.mockResolvedValue([syntheticPoint(7, '20557'), syntheticPoint(8, 'SOL 001, Aténska')]);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      render(<MapTestRouter />);

      expect(await screen.findByRole('heading', { name: skMap.mapUnavailableTitle })).not.toBeNull();
      await user.type(await screen.findByRole('searchbox'), 'sol 001');
      expect(screen.queryByRole('button', { name: /20557/ })).toBeNull();
      await user.click(screen.getByRole('button', { name: /SOL 001, Aténska/ }));

      expect(reportRoute().state.reportTarget).toEqual({ kind: 'light-point', lightPointId: 8 });
      consoleError.mockRestore();
    });
  });

  it('switches shared locale and map theme without recentering or changing route state', async () => {
    const user = userEvent.setup();
    render(<MapTestRouter />);
    const map = screen.getByRole('region');
    moveMap.mockClear();

    expect(screen.getByRole('button', { name: 'SK – Slovenčina' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'EN – Angličtina' }).getAttribute('aria-pressed')).toBe('false');
    await user.click(screen.getByRole('button', { name: 'EN – Angličtina' }));
    expect(screen.getByRole('button', { name: 'SK – Slovak' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'EN – English' }).getAttribute('aria-pressed')).toBe('true');
    expect(map.getAttribute('aria-label')).toBe(getReportFormMessages('en').map.regionLabel);
    await user.click(screen.getByRole('button', { name: /Switch map theme/ }));

    expect(mocks.setColorScheme).toHaveBeenCalledWith('dark');
    expect(moveMap).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });
});
