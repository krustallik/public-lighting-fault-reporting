import { describe, expect, it } from 'vitest';
import { assertDisposableE2EDatabaseConfig } from '../e2e-support/disposableDatabaseConfig.js';

const base = {
  NODE_ENV: 'test',
  P5_E2E_ALLOW_DB_RESET: 'true',
  DB_HOST: '127.0.0.1',
  DB_NAME: 'p5_e2e_admin',
  DB_USER: 'ci_test',
  DB_PASSWORD: 'synthetic-only',
} satisfies NodeJS.ProcessEnv;

describe('disposable E2E database operation guard', () => {
  it('accepts the local database made for the browser tests', () => {
    expect(() => assertDisposableE2EDatabaseConfig(base)).not.toThrow();
  });

  it.each([
    ['another database', { DB_NAME: 'lighting_faults' }],
    ['another machine', { DB_HOST: 'db.example.test' }],
    ['a production process', { NODE_ENV: 'production' }],
    ['a missing reset flag', { P5_E2E_ALLOW_DB_RESET: undefined }],
    ['a missing user', { DB_USER: '' }],
    ['a missing password', { DB_PASSWORD: '' }],
  ] as const)('refuses %s before any table is emptied', (_label, override) => {
    expect(() => assertDisposableE2EDatabaseConfig({ ...base, ...override })).toThrow('disposable local database');
  });
});
