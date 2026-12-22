import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolveMapTileConfig } from '@/config/mapTiles';

afterEach(() => vi.unstubAllEnvs());

describe('map tile provider gates', () => {
  it('defaults to no layer and never falls back to an external provider', () => {
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'disabled');
    expect(resolveMapTileConfig('light')).toMatchObject({ enabled: false, provider: 'disabled', url: '' });
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'unknown');
    expect(resolveMapTileConfig('light').enabled).toBe(false);
  });

  it('uses exact CARTO light/dark raster templates, public key placement and attribution only when approved', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'carto');
    vi.stubEnv('VITE_CARTO_TILES_APPROVED', 'false');
    vi.stubEnv('VITE_CARTO_PUBLIC_KEY', 'test-key');
    expect(resolveMapTileConfig('light').enabled).toBe(false);
    vi.stubEnv('VITE_CARTO_TILES_APPROVED', 'true');
    const light = resolveMapTileConfig('light');
    const dark = resolveMapTileConfig('dark');
    expect(light.url).toBe('https://basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}.png?key=test-key');
    expect(dark.url).toBe('https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=test-key');
    expect(light.attribution).toContain('OpenStreetMap contributors');
    expect(light.attribution).toContain('CARTO');
    expect(light.maxZoom).toBe(18);
  });

  it('omits CARTO for a missing key and rejects synthetic tiles in production', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'carto');
    vi.stubEnv('VITE_CARTO_TILES_APPROVED', 'true');
    vi.stubEnv('VITE_CARTO_PUBLIC_KEY', '');
    expect(resolveMapTileConfig('light').enabled).toBe(false);
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'synthetic');
    expect(resolveMapTileConfig('light').enabled).toBe(false);
  });

  it('uses OpenStreetMap with its attribution in production until there is a CARTO key', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'osm');
    vi.stubEnv('VITE_CARTO_PUBLIC_KEY', '');
    expect(resolveMapTileConfig('light')).toMatchObject({
      provider: 'osm', enabled: true, url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19,
    });
    expect(resolveMapTileConfig('light').attribution).toContain('OpenStreetMap contributors');
    expect(resolveMapTileConfig('light').attribution).not.toContain('CARTO');
  });

  it('allows synthetic tiles in development and darkens only OpenStreetMap, which has no dark tiles', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('MODE', 'development');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'synthetic');
    vi.stubEnv('VITE_LOCAL_UAT_MODE', 'false');
    const syntheticLight = resolveMapTileConfig('light');
    const syntheticDark = resolveMapTileConfig('dark');
    expect(syntheticLight).toMatchObject({ enabled: true, provider: 'synthetic' });
    expect(syntheticLight.url).toContain('/tiles/light/');
    expect(syntheticDark.url).toContain('/tiles/dark/');
    expect(syntheticLight.url).not.toBe(syntheticDark.url);
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'osm');
    expect(resolveMapTileConfig('dark').url).toContain('tile.openstreetmap.org');
    const styles = readFileSync(new URL('../../apps/public/src/components/LightPointsMap/LightPointsMap.module.css', import.meta.url), 'utf8');
    expect(styles).toMatch(/data-tile-provider='osm'[^}]*filter:/s);
    expect(styles).not.toMatch(/data-tile-provider='carto'[^}]*filter:/s);
  });

  it('uses same-origin local synthetic tiles only for the explicit UAT development mode', () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('MODE', 'development');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'synthetic');
    vi.stubEnv('VITE_LOCAL_UAT_MODE', 'true');
    expect(resolveMapTileConfig('light').url).toBe('/__local_uat/tiles/light/{z}/{x}/{y}.svg');
    expect(resolveMapTileConfig('dark').url).toBe('/__local_uat/tiles/dark/{z}/{x}/{y}.svg');

    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');
    expect(resolveMapTileConfig('light').enabled).toBe(false);
  });

  it('keeps synthetic same-origin tiles in the explicit isolated Docker UAT build only', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'local-uat');
    vi.stubEnv('VITE_MAP_TILE_PROVIDER', 'synthetic');
    vi.stubEnv('VITE_LOCAL_UAT_MODE', 'true');
    expect(resolveMapTileConfig('light')).toMatchObject({
      enabled: true,
      provider: 'synthetic',
      url: '/__local_uat/tiles/light/{z}/{x}/{y}.svg',
    });
    vi.stubEnv('MODE', 'production');
    expect(resolveMapTileConfig('light').enabled).toBe(false);
  });
});
