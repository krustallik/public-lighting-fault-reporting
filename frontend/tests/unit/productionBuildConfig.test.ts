import path from 'node:path';
import { build, type Rolldown } from 'vite';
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

  // Safari understands the short form "(width <= 600px)" only since 16.4; an older iPhone would get the page of a computer.
  it.each(['public', 'admin'])('writes the narrow layout of the %s site so that phones of 2022 use it', async (app) => {
    const result = await build({
      configFile: path.resolve(import.meta.dirname, `../../apps/${app}/vite.config.ts`),
      mode: 'test',
      logLevel: 'silent',
      build: { write: false },
    });
    const files = [result as Rolldown.RolldownOutput].flat().flatMap(({ output }) => output);
    const styles = files
      .map((file) => (file.type === 'asset' && /\.css$/.test(file.fileName) ? file.source : ''))
      .join('');

    expect(styles).toMatch(/@media[^{]*\((min|max)-width/);
    expect(styles).not.toMatch(/@media[^{]*\bwidth ?[<>]/);
  });
});
