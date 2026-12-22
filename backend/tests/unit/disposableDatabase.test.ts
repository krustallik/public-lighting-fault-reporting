import { describe, expect, it } from 'vitest';
import { assertDisposableDatabase } from '../e2e-support/disposableDatabase.js';

const base = {
  NODE_ENV: 'test',
  E2E_ALLOW_DB_RESET: 'true',
  DB_HOST: '127.0.0.1',
  DB_NAME: 'lighting_e2e_test',
  DB_USER: 'ci_test',
  DB_PASSWORD: 'synthetic-only',
} satisfies NodeJS.ProcessEnv;

describe('disposable E2E database operation guard', () => {
  it('accepts the local database made for the browser tests', () => {
    expect(() => assertDisposableDatabase(base)).not.toThrow();
  });

  it.each([
    ['another database', { DB_NAME: 'lighting_faults' }],
    ['another machine', { DB_HOST: 'db.example.test' }],
    ['a production process', { NODE_ENV: 'production' }],
    ['a missing reset flag', { E2E_ALLOW_DB_RESET: undefined }],
    ['a missing user', { DB_USER: '' }],
    ['a missing password', { DB_PASSWORD: '' }],
  ] as const)('refuses %s before any table is emptied', (_label, override) => {
    expect(() => assertDisposableDatabase({ ...base, ...override })).toThrow('disposable local database');
  });
});
