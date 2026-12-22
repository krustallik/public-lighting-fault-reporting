import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapTiles } from '@/config/mapTiles';

afterEach(() => vi.unstubAllEnvs());

describe('the map in the background', () => {
  it('is OpenStreetMap, darkened by the page in the dark theme, when nothing is set', () => {
    for (const name of ['URL', 'URL_DARK']) vi.stubEnv(`VITE_MAP_TILE_${name}`, '');
    expect(mapTiles('light')).toMatchObject({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      maxZoom: 19,
      darkened: false,
    });
    expect(mapTiles('light').attribution).toContain('OpenStreetMap contributors');
    expect(mapTiles('dark')).toEqual({ ...mapTiles('light'), darkened: true });
  });

  it('is any other service through settings alone, with its own dark tiles if it has them', () => {
    vi.stubEnv('VITE_MAP_TILE_URL', 'https://tiles.example.test/light/{z}/{x}/{y}.png?key=abc');
    vi.stubEnv('VITE_MAP_ATTRIBUTION', 'Another owner');
    vi.stubEnv('VITE_MAP_MAX_ZOOM', '17');
    const light = {
      url: 'https://tiles.example.test/light/{z}/{x}/{y}.png?key=abc',
      attribution: 'Another owner',
      maxZoom: 17,
    };
    expect(mapTiles('light')).toEqual({ ...light, darkened: false });
    expect(mapTiles('dark')).toEqual({ ...light, darkened: true });

    vi.stubEnv('VITE_MAP_TILE_URL_DARK', 'https://tiles.example.test/dark/{z}/{x}/{y}.png?key=abc');
    expect(mapTiles('light')).toEqual({ ...light, darkened: false });
    expect(mapTiles('dark')).toEqual({
      ...light,
      url: 'https://tiles.example.test/dark/{z}/{x}/{y}.png?key=abc',
      darkened: false,
    });
  });
});
