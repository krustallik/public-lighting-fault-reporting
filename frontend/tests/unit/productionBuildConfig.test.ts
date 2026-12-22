import { describe, expect, it } from 'vitest';
import { assertProductionBuildConfig } from '../../scripts/productionBuildConfig';

describe('production frontend build', () => {
  it('accepts the map settings, whose key is part of the public address', () => {
    expect(() =>
      assertProductionBuildConfig({
        VITE_MAP_TILE_URL: 'https://tiles.example.test/{z}/{x}/{y}.png?key=public',
        SMTP_PASSWORD: 'stays on the server',
      }),
    ).not.toThrow();
  });

  it.each(['VITE_AUSEMIO_API_KEY', 'VITE_JWT_SECRET', 'VITE_SMTP_PASSWORD'])('refuses %s', (name) => {
    expect(() => assertProductionBuildConfig({ [name]: 'must-not-be-bundled' })).toThrow(name);
    expect(() => assertProductionBuildConfig({ [name]: '' })).not.toThrow();
  });
});
