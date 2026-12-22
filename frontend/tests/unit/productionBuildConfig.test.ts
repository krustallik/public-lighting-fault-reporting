import { describe, expect, it } from 'vitest';
import { assertProductionBuildConfig } from '../../scripts/productionBuildConfig';

const publicBuild = {
  VITE_MAP_TILE_PROVIDER: 'carto',
  VITE_CARTO_TILES_APPROVED: 'true',
  VITE_CARTO_PUBLIC_KEY: 'synthetic-public-test-key',
};

describe('production frontend build configuration', () => {
  it('accepts OpenStreetMap, or CARTO with its key, for the public application', () => {
    expect(() => assertProductionBuildConfig('public', { VITE_MAP_TILE_PROVIDER: 'osm' })).not.toThrow();
    expect(() => assertProductionBuildConfig('public', publicBuild)).not.toThrow();
    expect(() => assertProductionBuildConfig('public', { ...publicBuild, VITE_CARTO_TILES_APPROVED: 'false' }))
      .toThrow(/CARTO configuration/);
    expect(() => assertProductionBuildConfig('public', { ...publicBuild, VITE_MAP_TILE_PROVIDER: 'disabled' }))
      .toThrow(/osm or carto/);
    expect(() => assertProductionBuildConfig('public', { ...publicBuild, VITE_CARTO_PUBLIC_KEY: ' ' }))
      .toThrow(/CARTO configuration/);
  });

  it('rejects server-only values in either browser build', () => {
    expect(() => assertProductionBuildConfig('admin', {
      VITE_MAIL_API_KEY: 'must-not-be-bundled',
    })).toThrow(/Server credentials/);
  });

  it('keeps CARTO configuration exclusively in the public build', () => {
    expect(() => assertProductionBuildConfig('admin', {
      VITE_CARTO_PUBLIC_KEY: 'synthetic-public-test-key',
    })).toThrow(/must not receive public CARTO/);
  });

  it('rejects AUSEMIO credentials from browser builds', () => {
    expect(() => assertProductionBuildConfig('public', {
      ...publicBuild,
      VITE_AUSEMIO_API_KEY: 'synthetic-forbidden',
    })).toThrow(/Server credentials/);
  });
});
