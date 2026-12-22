// @vitest-environment jsdom
import type { PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { LightPoint } from '@/types/lightPoint';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';

const mocks = vi.hoisted(() => ({
  map: {
    setView: vi.fn(),
    getContainer: vi.fn(() => null),
    getBoundsZoom: vi.fn(() => 14),
    setMinZoom: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  },
  getLightPoints: vi.fn(),
  setColorScheme: vi.fn(),
  throwMapRender: false,
}));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children, center, zoom, maxZoom, maxBounds, maxBoundsViscosity, scrollWheelZoom: _scrollWheelZoom, zoomControl: _zoomControl, ...props }: PropsWithChildren<Record<string, unknown>>) => {
    if (mocks.throwMapRender) throw new Error('Synthetic map render failure');
    return (
      <div {...props} data-testid="map-container" data-center={JSON.stringify(center)} data-zoom={zoom} data-max-zoom={maxZoom} data-max-bounds={JSON.stringify(maxBounds)} data-max-bounds-viscosity={maxBoundsViscosity} data-scroll-wheel-zoom={String(_scrollWheelZoom)}>
        {children}
      </div>
    );
  },
  TileLayer: ({ eventHandlers }: { eventHandlers?: { loading?: () => void; tileload?: () => void; tileerror?: () => void; load?: () => void } }) => (
    <>
      <button data-testid="tiles-start" onClick={() => eventHandlers?.loading?.()} />
      <button data-testid="tile-load" onClick={() => eventHandlers?.tileload?.()} />
      <button data-testid="tile-error" onClick={() => eventHandlers?.tileerror?.()} />
      <button data-testid="tiles-complete" onClick={() => eventHandlers?.load?.()} />
    </>
  ),
  ZoomControl: ({ zoomInTitle, zoomOutTitle }: { zoomInTitle?: string; zoomOutTitle?: string }) => (
    <div data-testid="zoom-control">
      <button type="button" aria-label={zoomInTitle}>+</button>
      <button type="button" aria-label={zoomOutTitle}>−</button>
    </div>
  ),
  useMap: () => mocks.map,
  useMapEvents: () => mocks.map,
  Marker: () => null,
  Circle: ({ radius }: { radius: number }) => <span data-testid="device-accuracy-circle" data-radius={radius} />,
  CircleMarker: ({ center, interactive }: { center: [number, number]; interactive?: boolean }) => (
    <span data-testid="device-location-marker" data-center={JSON.stringify(center)} data-interactive={String(interactive)} />
  ),
  Popup: ({ children }: PropsWithChildren) => <>{children}</>,
}));

vi.mock('@/hooks/usePrefersColorScheme', () => ({
  usePrefersColorScheme: () => ['light', mocks.setColorScheme],
}));

vi.mock('@/services/lightPointsApi', () => ({
  getLightPoints: mocks.getLightPoints,
}));

vi.mock('@/components/LightPointsMap/MarkerClusterLayer', () => ({
  MarkerClusterLayer: ({
    points,
    onSelectPoint,
  }: {
    points: LightPoint[];
    onSelectPoint: (point: LightPoint, trigger: HTMLElement) => void;
  }) => (
    <>
      {points.map((point) => (
        <button key={point.id} type="button" aria-label={`Synthetic map marker ${point.inventory_number}`} onClick={(event) => onSelectPoint(point, event.currentTarget)}>
          {point.inventory_number}
        </button>
      ))}
    </>
  ),
}));

import { LightPointsMap } from '@/components/LightPointsMap/LightPointsMap';
import { KOSICE_MAP_BOUNDS } from '@/config/kosiceMapBounds';
import { getReportFormMessages } from '@/i18n/reportFormMessages';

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
  vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'synthetic');
  vi.stubEnv('VITE_ALLOW_DEVICE_MAP_RECENTER', 'true');
  mocks.map.setView.mockReset();
  mocks.map.getBoundsZoom.mockReset();
  mocks.map.getBoundsZoom.mockReturnValue(14);
  mocks.map.setMinZoom.mockReset();
  mocks.map.on.mockReset();
  mocks.map.off.mockReset();
  mocks.getLightPoints.mockReset();
  mocks.setColorScheme.mockReset();
  mocks.throwMapRender = false;
  mocks.getLightPoints.mockResolvedValue([syntheticPoint()]);
  geoSuccess = undefined;
  setPermission('granted');
  setGeolocation((success) => {
    geoSuccess = success;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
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

  it('caps interactive map zoom at the raster provider tile maximum', async () => {
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'carto');
    vi.stubEnv('VITE_CARTO_TILES_APPROVED', 'true');
    vi.stubEnv('VITE_CARTO_PUBLIC_KEY', 'synthetic-public-key');
    render(<MapTestRouter />);

    expect(screen.getByTestId('map-container').getAttribute('data-max-zoom')).toBe('18');
  });

  it('constrains panning and zoom-out to the Košice boundary extent for the current viewport', async () => {
    render(<MapTestRouter />);

    const mapContainer = screen.getByTestId('map-container');
    expect(JSON.parse(mapContainer.getAttribute('data-max-bounds') ?? 'null')).toEqual(KOSICE_MAP_BOUNDS);
    expect(mapContainer.getAttribute('data-max-bounds-viscosity')).toBe('1');
    await waitFor(() => expect(mocks.map.getBoundsZoom).toHaveBeenCalledWith(KOSICE_MAP_BOUNDS, true));
    expect(mocks.map.setMinZoom).toHaveBeenNthCalledWith(1, 0);
    expect(mocks.map.setMinZoom).toHaveBeenNthCalledWith(2, 14);
    expect(mocks.map.on).toHaveBeenCalledWith('resize', expect.any(Function));

    const resizeListener = mocks.map.on.mock.calls.find(([eventName]) => eventName === 'resize')?.[1] as (() => void) | undefined;
    expect(resizeListener).toBeTypeOf('function');
    mocks.map.getBoundsZoom.mockReturnValue(12);
    act(() => resizeListener?.());
    expect(mocks.map.setMinZoom).toHaveBeenNthCalledWith(3, 0);
    expect(mocks.map.setMinZoom).toHaveBeenNthCalledWith(4, 12);
  });

  it('does not expose CARTO tile counters and keeps the map usable when some tiles fail', async () => {
    vi.stubEnv('VITE_LIVE_PROVIDER_UAT', 'true');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'carto');
    vi.stubEnv('VITE_CARTO_TILES_APPROVED', 'true');
    vi.stubEnv('VITE_CARTO_PUBLIC_KEY', 'synthetic-public-key');
    render(<MapTestRouter />);

    expect(screen.queryByTestId('live-tile-status')).toBeNull();
    fireEvent.click(screen.getByTestId('tiles-start'));
    fireEvent.click(screen.getByTestId('tile-load'));
    fireEvent.click(screen.getByTestId('tile-error'));
    fireEvent.click(screen.getByTestId('tiles-complete'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('map-controls-bottom')).not.toBeNull();
  });

  it('keeps CARTO diagnostics out of a production build with another map', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_LIVE_PROVIDER_UAT', 'true');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'carto');
    vi.stubEnv('VITE_CARTO_TILES_APPROVED', 'true');
    vi.stubEnv('VITE_CARTO_PUBLIC_KEY', 'synthetic-public-key');
    render(<MapTestRouter />);

    expect(screen.queryByTestId('live-tile-status')).toBeNull();
    expect(screen.queryByText(/CARTO: od otvorenia mapy načítaných/)).toBeNull();
  });

  it('shows every lamp from the list with no status filtering and only one action per lamp', async () => {
    mocks.getLightPoints.mockResolvedValue([
      syntheticPoint(1, '20557'), syntheticPoint(2, 'SOL 001, Aténska'), syntheticPoint(3, '3'),
    ]);
    render(<MapTestRouter />);

    expect(await screen.findAllByRole('button', { name: /^Synthetic map marker / })).toHaveLength(3);
    expect(screen.getByRole('region', { name: skMap.regionLabel })).not.toBeNull();
    expect(screen.getByText(skMap.hint)).not.toBeNull();
    expect(screen.queryByText(/vlastné miesto|own place|custom/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /bez výberu bodu|without selecting/i })).toBeNull();
    expect(screen.queryByTestId('device-location-marker')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('list', { name: /svetelné body/i })).toBeNull();
    const recenter = screen.getByRole('button', { name: /Vycentrovať mapu/ });
    expect(recenter.className).toContain('recenterButton');
  });

  it('selecting a lamp goes straight to the report form with only the lamp id', async () => {
    const user = userEvent.setup();
    mocks.getLightPoints.mockResolvedValue([syntheticPoint(7, '20557')]);
    render(<MapTestRouter />);
    await user.click(await screen.findByRole('button', { name: 'Synthetic map marker 20557' }));

    const route = reportRoute();
    expect(route.pathname).toBe('/report');
    expect(route.search).toBe('');
    expect(route.state.reportTarget).toEqual({ kind: 'light-point', lightPointId: 7 });
  });

  it('shows the device position as a dot and accuracy ring but never as a report target and does not recenter on its own', async () => {
    render(<MapTestRouter />);
    await waitFor(() => expect(geoSuccess).toBeDefined());
    expect(screen.queryByTestId('device-location-marker')).toBeNull();
    await act(async () => geoSuccess?.(position()));

    expect(mocks.map.setView).not.toHaveBeenCalled();
    const dot = screen.getByTestId('device-location-marker');
    expect(dot.getAttribute('data-center')).toBe('[48.7,21.25]');
    expect(dot.getAttribute('data-interactive')).toBe('false');
    expect(screen.getByTestId('device-accuracy-circle').getAttribute('data-radius')).toBe('15');
    expect(screen.getByTestId('map-container').getAttribute('data-center')).toBe('[48.7164,21.2611]');
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });

  it('keeps recenter disabled when config is false and uses neutral availability wording', async () => {
    vi.stubEnv('VITE_ALLOW_DEVICE_MAP_RECENTER', 'false');
    const user = userEvent.setup();
    render(<MapTestRouter />);
    await waitFor(() => expect(geoSuccess).toBeDefined());
    await act(async () => geoSuccess?.(position()));

    const recenter = screen.getByRole('button', { name: skMap.recenterLabel }) as HTMLButtonElement;
    expect(recenter.disabled).toBe(true);
    expect(recenter.title).toBe(skMap.recenterBlocked);
    await user.click(recenter);
    expect(mocks.map.setView).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });

  it('re-centers the viewport only, without choosing a target', async () => {
    const user = userEvent.setup();
    render(<MapTestRouter />);
    await waitFor(() => expect(geoSuccess).toBeDefined());
    await act(async () => geoSuccess?.(position(48.7164, 21.2611)));

    const recenter = screen.getByRole('button', { name: skMap.recenterLabel }) as HTMLButtonElement;
    expect(recenter.disabled).toBe(false);
    await user.click(recenter);

    expect(mocks.map.setView).toHaveBeenCalledWith([48.7164, 21.2611], expect.any(Number), { animate: false });
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });

  it('does not ask or complain on entry when location was not allowed yet, and only asks after a tap', async () => {
    setPermission('prompt');
    let calls = 0;
    setGeolocation((success) => { calls += 1; geoSuccess = success; });
    const user = userEvent.setup();
    render(<MapTestRouter />);

    const recenter = await screen.findByRole('button', { name: skMap.recenterLabel }) as HTMLButtonElement;
    await act(async () => { await Promise.resolve(); });
    expect(calls).toBe(0);
    expect(recenter.disabled).toBe(false);
    expect(recenter.title).toBe(skMap.recenterLabel);
    expect(screen.queryByText(skMap.locationMessages.denied)).toBeNull();

    await user.click(recenter);
    await waitFor(() => expect(calls).toBe(1));
    await act(async () => geoSuccess?.(position(48.72, 21.27)));
    expect(mocks.map.setView).toHaveBeenCalledWith([48.72, 21.27], expect.any(Number), { animate: false });
    expect(screen.getByTestId('device-location-marker').getAttribute('data-center')).toBe('[48.72,21.27]');
  });

  it('says that location is not allowed only after the visitor asked for it', async () => {
    setPermission('denied');
    setGeolocation((_success, error) => {
      error?.({ code: 1, message: 'Synthetic denial' } as GeolocationPositionError);
    });
    const user = userEvent.setup();
    render(<MapTestRouter />);

    const recenter = await screen.findByRole('button', { name: skMap.recenterLabel });
    expect(screen.queryByText(skMap.locationMessages.denied)).toBeNull();
    await user.click(recenter);
    expect(await screen.findByText(skMap.locationMessages.denied)).toBeTruthy();
    expect(screen.queryByTestId('device-location-marker')).toBeNull();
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

    const recenter = screen.getByRole('button', { name: skMap.recenterLabel }) as HTMLButtonElement;
    await waitFor(() => expect(calls).toBe(1));
    await waitFor(() => expect(recenter.disabled).toBe(false));
    expect(recenter.title).toBe(skMap.recenterRetryLabel);

    await user.click(recenter);
    await waitFor(() => expect(calls).toBe(2));
    await act(async () => retrySuccess?.(position(48.72, 21.27)));

    expect(mocks.map.setView).toHaveBeenCalledOnce();
    expect(mocks.map.setView).toHaveBeenCalledWith([48.72, 21.27], expect.any(Number), { animate: false });
    expect(screen.getByRole('status').textContent).toContain(skMap.recenterStatus);
  });

  it('tells the resident when the lamp list cannot be loaded and offers no route to a report', async () => {
    mocks.getLightPoints.mockRejectedValue(new Error('Synthetic API failure'));
    render(<MapTestRouter />);

    const warning = await screen.findByText(skMap.pointsFailure);
    expect(warning.getAttribute('role')).toBe('status');
    expect(screen.queryByRole('button', { name: /Synthetic map marker/ })).toBeNull();
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });

  describe('when the map itself is unavailable', () => {
    it('lists the lamps in a searchable chooser when a later zoom batch has no tiles', async () => {
      render(<MapTestRouter />);
      await screen.findByRole('button', { name: /Synthetic map marker/ });

      fireEvent.click(screen.getByTestId('tiles-start'));
      fireEvent.click(screen.getByTestId('tile-load'));
      fireEvent.click(screen.getByTestId('tiles-complete'));
      expect(screen.queryByRole('heading', { name: skMap.mapUnavailableTitle })).toBeNull();

      fireEvent.click(screen.getByTestId('tiles-start'));
      fireEvent.click(screen.getByTestId('tiles-complete'));

      expect(await screen.findByRole('heading', { name: skMap.mapUnavailableTitle })).not.toBeNull();
      expect(screen.getByTestId('fallback-known-points')).not.toBeNull();
      expect(screen.queryByRole('button', { name: /ručne|manually/i })).toBeNull();
    });

    it('lets the resident find a lamp by its number and continue to the report when rendering fails', async () => {
      mocks.throwMapRender = true;
      mocks.getLightPoints.mockResolvedValue([syntheticPoint(7, '20557'), syntheticPoint(8, 'SOL 001, Aténska')]);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      render(<MapTestRouter />);

      expect(await screen.findByRole('heading', { name: skMap.mapUnavailableTitle })).not.toBeNull();
      await user.type(await screen.findByRole('searchbox'), 'sol 001');
      expect(screen.queryByRole('button', { name: /20557/ })).toBeNull();
      await user.click(screen.getByRole('button', { name: /SOL 001, Aténska/ }));

      expect(reportRoute().state.reportTarget).toEqual({ kind: 'light-point', lightPointId: 8 });
    });

    it('shows the chooser when tiles are disabled and when the first tile batch all fails', async () => {
      vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'disabled');
      render(<MapTestRouter />);
      expect(await screen.findByRole('heading', { name: skMap.mapUnavailableTitle })).not.toBeNull();
      expect(await screen.findByTestId('fallback-known-points')).not.toBeNull();

      cleanup();
      vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'synthetic');
      render(<MapTestRouter />);
      fireEvent.click(screen.getByTestId('tile-error'));
      fireEvent.click(screen.getByTestId('tiles-complete'));
      expect(await screen.findByRole('heading', { name: skMap.mapUnavailableTitle })).not.toBeNull();
    });
  });

  it('switches shared locale and map theme without recentering or changing route state', async () => {
    const user = userEvent.setup();
    render(<MapTestRouter />);
    const map = screen.getByRole('region');
    const initialCenter = screen.getByTestId('map-container').getAttribute('data-center');

    expect(screen.getByRole('button', { name: 'SK – Slovenčina' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'EN – Angličtina' }).getAttribute('aria-pressed')).toBe('false');
    await user.click(screen.getByRole('button', { name: 'EN – Angličtina' }));
    expect(screen.getByRole('button', { name: 'SK – Slovak' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'EN – English' }).getAttribute('aria-pressed')).toBe('true');
    expect(map.getAttribute('aria-label')).toBe(getReportFormMessages('en').map.regionLabel);
    await user.click(screen.getByRole('button', { name: /Switch map theme/ }));

    expect(mocks.setColorScheme).toHaveBeenCalledWith('dark');
    expect(mocks.map.setView).not.toHaveBeenCalled();
    expect(screen.getByTestId('map-container').getAttribute('data-center')).toBe(initialCenter);
    expect(screen.queryByLabelText('Report navigation')).toBeNull();
  });
});
