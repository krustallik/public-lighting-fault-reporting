// @vitest-environment jsdom
import { answerTiles, resizeMap, tiles } from './support/leafletInJsdom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import L from 'leaflet';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeafletMap } from '@/components/LightPointsMap/LeafletMap';
import { KOSICE_MAP_BOUNDS } from '@/config/kosiceMapBounds';
import type { LightPoint } from '@/types/lightPoint';

const lamp = (id: number, latitude = 48.71, longitude = 21.26): LightPoint => ({
  id,
  inventory_number: `INV-${id}`,
  latitude,
  longitude,
});

let map: L.Map | null;
const onSelect = vi.fn();
const onTiles = vi.fn();
const onReady = (ready: L.Map | null) => {
  map = ready;
};
const props: ComponentProps<typeof LeafletMap> = {
  tiles: { url: 'https://tiles.example.test/{z}/{x}/{y}.png', attribution: 'Tile owner', maxZoom: 18, darkened: false },
  points: [],
  labels: { inventory: 'Lamp', choose: 'Choose', zoomIn: 'Closer', zoomOut: 'Farther' },
  devicePosition: null,
  onReady,
  onTiles,
  onSelect,
};
const show = (changes: Partial<typeof props> = {}) => <LeafletMap {...props} {...changes} />;
const clusters = () => [...document.querySelectorAll('.marker-cluster')];

beforeEach(() => {
  resizeMap(800, 600);
  onSelect.mockReset();
  onTiles.mockReset();
});
afterEach(cleanup);

describe('the map', () => {
  it('stays inside the city and does not zoom closer than its tiles go', () => {
    render(show());
    expect(map!.options.maxBounds).toEqual(L.latLngBounds(KOSICE_MAP_BOUNDS as L.LatLngBoundsLiteral));
    expect(map!.getMaxZoom()).toBe(18);
    expect(map!.getMinZoom()).toBe(map!.getBoundsZoom(KOSICE_MAP_BOUNDS, true));
  });

  it('allows a narrower screen to zoom out farther than a wide one did', () => {
    resizeMap(3000, 2000);
    render(show());
    const wide = map!.getMinZoom();
    act(() => resizeMap(300, 500));
    expect(map!.getMinZoom()).toBeLessThan(wide);
  });

  it('names the owner of the tiles and replaces them when the theme brings other ones', () => {
    const view = render(show());
    expect(document.querySelector('.leaflet-control-attribution')!.textContent).toContain('Tile owner');
    expect(tiles().length).toBeGreaterThan(0);
    const { lat } = map!.getCenter();
    view.rerender(show({ tiles: { ...props.tiles, url: 'https://tiles.example.test/dark/{z}/{x}/{y}.png' } }));
    expect(tiles().every((tile) => tile.src.includes('/dark/'))).toBe(true);
    expect(map!.getCenter().lat).toBe(lat);
  });

  it('tells after each batch whether at least one tile arrived', () => {
    render(show());
    answerTiles((index) => (index === 0 ? 'load' : 'error'));
    expect(onTiles.mock.calls).toEqual([[true]]);
    act(() => {
      map!.setZoom(15, { animate: false });
    });
    answerTiles(() => 'error');
    expect(onTiles.mock.lastCall).toEqual([false]);
  });

  it('renames the zoom buttons with the language', () => {
    const view = render(show());
    expect(screen.getByRole('button', { name: 'Closer' })).toBeTruthy();
    view.rerender(show({ labels: { ...props.labels, zoomIn: 'Priblížiť' } }));
    expect(screen.getByRole('button', { name: 'Priblížiť' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Closer' })).toBeNull();
  });

  it('is removed completely with the page', () => {
    const view = render(show({ points: [lamp(1)] }));
    view.unmount();
    expect(map).toBeNull();
    expect(document.querySelector('.leaflet-pane')).toBeNull();
  });
});

describe('lamps', () => {
  it('are buttons with the number of the lamp, and the popup reports exactly that lamp', () => {
    render(show({ points: [lamp(9), lamp(10, 48.75, 21.3)] }));
    const marker = screen.getByRole('button', { name: 'Lamp: INV-9. Choose' });
    expect(marker.tabIndex).toBe(0);
    fireEvent.click(marker);
    expect(onSelect).not.toHaveBeenCalled();
    expect(document.querySelector('.leaflet-popup')!.textContent).toContain('Lamp: INV-9');
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    expect(onSelect.mock.calls).toEqual([[lamp(9)]]);
  });

  it.each([
    [5, 'small'],
    [20, 'medium'],
    [70, 'large'],
  ])('close to each other are one %s-lamp %s circle', (count, size) => {
    render(show({ points: Array.from({ length: count }, (_, index) => lamp(index + 1)) }));
    expect(clusters()).toHaveLength(1);
    expect(clusters()[0].textContent).toBe(String(count));
    expect(clusters()[0].classList).toContain(`marker-cluster-${size}`);
  });

  describe('in a long list', () => {
    const points = Array.from({ length: 4500 }, (_, index) => lamp(index + 1));

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('are added in parts, so that the page can answer in between', () => {
      render(show({ points }));
      expect(clusters().map((cluster) => cluster.textContent)).toEqual(['2000']);
      vi.runAllTimers();
      expect(clusters().map((cluster) => cluster.textContent)).toEqual(['4500']);
    });

    it('do not come back when the page is left before the last part', () => {
      const view = render(show({ points }));
      view.unmount();
      expect(() => vi.runAllTimers()).not.toThrow();
      expect(clusters()).toHaveLength(0);
    });

    it('are replaced by a newer list also before the last part', () => {
      const view = render(show({ points }));
      view.rerender(show({ points: points.slice(0, 7) }));
      vi.runAllTimers();
      expect(clusters().map((cluster) => cluster.textContent)).toEqual(['7']);
    });
  });

  it('are not drawn again when only something else on the page changed', () => {
    const points = [lamp(1)];
    const view = render(show({ points }));
    const marker = screen.getByRole('button', { name: /INV-1/ });
    view.rerender(show({ points, labels: { ...props.labels } }));
    expect(screen.getByRole('button', { name: /INV-1/ })).toBe(marker);
  });
});

describe('a change of the language or of the page around the map', () => {
  it('renames the lamps and an open popup in place', () => {
    const points = [lamp(1)];
    const view = render(show({ points }));
    const marker = screen.getByRole('button', { name: 'Lamp: INV-1. Choose' });
    fireEvent.click(marker);
    const labels = { ...props.labels, inventory: 'Lampa', choose: 'Vybrať' };
    const selected = vi.fn();
    view.rerender(show({ points, labels, onSelect: selected }));

    expect(screen.getByRole('button', { name: 'Lampa: INV-1. Vybrať' })).toBe(marker);
    expect(marker.title).toBe('Lampa: INV-1. Vybrať');
    expect(document.querySelector('.leaflet-popup')!.textContent).toContain('Lampa: INV-1');
    fireEvent.click(screen.getByRole('button', { name: 'Vybrať' }));
    expect(selected.mock.calls).toEqual([[lamp(1)]]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('names also the lamps that appear only later', () => {
    const points = Array.from({ length: 5 }, (_, index) => lamp(index + 1, 48.71 + index / 1000));
    const view = render(show({ points }));
    expect(screen.queryByRole('button', { name: /INV-3/ })).toBeNull();
    view.rerender(show({ points, labels: { ...props.labels, inventory: 'Lampa' } }));
    act(() => {
      map!.setView([48.712, 21.26], 18, { animate: false });
    });
    expect(screen.getByRole('button', { name: 'Lampa: INV-3. Choose' })).toBeTruthy();
  });
});

describe('position of the device', () => {
  const position = { latitude: 48.7, longitude: 21.25, accuracy: 40 };
  const drawn = () => [
    document.querySelectorAll('.device-location-marker').length,
    document.querySelectorAll('.device-accuracy').length,
  ];

  it('is one dot that follows the device and cannot be clicked', () => {
    const view = render(show({ devicePosition: position }));
    expect(drawn()).toEqual([1, 1]);
    expect(document.querySelector('.device-location-marker')!.classList).not.toContain('leaflet-interactive');
    view.rerender(show({ devicePosition: { ...position, latitude: 48.71 } }));
    expect(drawn()).toEqual([1, 1]);
    view.rerender(show());
    expect(drawn()).toEqual([0, 0]);
  });

  it.each([null, 14, 2001])('has no accuracy circle for an accuracy of %s m', (accuracy) => {
    render(show({ devicePosition: { ...position, accuracy } }));
    expect(drawn()).toEqual([1, 0]);
  });
});
