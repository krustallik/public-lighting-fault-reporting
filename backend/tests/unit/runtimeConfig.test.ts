import { describe, expect, it, vi } from 'vitest';
import { createRuntimeConfig } from '../../src/config/index.js';

const PUBLIC_ORIGIN = 'https://mapa.example.sk';
const ADMIN_ORIGIN = 'https://admin.example.sk';

const strongJwt = Buffer.from([
  19, 203, 44, 91, 7, 166, 230, 51, 116, 9, 189, 64, 233, 18, 143, 78, 91, 4, 172, 225, 36, 105, 252, 11, 147, 55, 204,
  63, 18, 171, 99, 240,
]).toString('base64url');

function productionEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    PUBLIC_ORIGIN,
    ADMIN_ORIGIN,
    TRUST_PROXY_CIDRS: '172.30.0.2/32',
    DB_HOST: 'db',
    DB_PORT: '5432',
    DB_NAME: 'lighting_faults',
    DB_USER: 'lighting_runtime',
    DB_PASSWORD: 'synthetic-runtime-password-for-tests',
    JWT_SECRET: strongJwt,
    ...overrides,
  };
}

describe('production runtime configuration boundary', () => {
  it('takes the two site addresses from the environment and least-privilege runtime settings', () => {
    const config = createRuntimeConfig(productionEnv());
    expect(config.nodeEnv).toBe('production');
    expect(config.publicOrigin).toBe(PUBLIC_ORIGIN);
    expect(config.adminOrigin).toBe(ADMIN_ORIGIN);
    expect(config.db.user).toBe('lighting_runtime');
  });

  it.each([
    ['missing public origin', { PUBLIC_ORIGIN: undefined }, 'PUBLIC_ORIGIN is required'],
    ['missing admin origin', { ADMIN_ORIGIN: undefined }, 'ADMIN_ORIGIN is required'],
    ['public origin without HTTPS', { PUBLIC_ORIGIN: 'http://mapa.example.sk' }, 'PUBLIC_ORIGIN must be a bare https'],
    [
      'admin origin with a path',
      { ADMIN_ORIGIN: 'https://admin.example.sk/panel' },
      'ADMIN_ORIGIN must be a bare https',
    ],
    [
      'admin origin with credentials',
      { ADMIN_ORIGIN: 'https://user:secret@admin.example.sk' },
      'ADMIN_ORIGIN must be a bare https',
    ],
    ['public and admin on one address', { ADMIN_ORIGIN: PUBLIC_ORIGIN }, 'two different addresses'],
    ['broad proxy trust', { TRUST_PROXY_CIDRS: '172.30.0.0/24' }, 'exactly one IPv4 /32'],
    ['two trusted proxies', { TRUST_PROXY_CIDRS: '172.30.0.2/32,172.30.0.3/32' }, 'exactly one IPv4 /32'],
    ['no trusted proxy', { TRUST_PROXY_CIDRS: undefined }, 'exactly one IPv4 /32'],
    ['default database user', { DB_USER: 'postgres' }, 'DB_USER must be'],
    ['default database password', { DB_PASSWORD: 'postgres' }, 'DB_PASSWORD must be'],
    [
      'bootstrap credential in HTTP runtime',
      { BOOTSTRAP_DB_PASSWORD: 'synthetic-forbidden' },
      'credentials must not be present in the HTTP runtime',
    ],
    [
      'migration credential in HTTP runtime',
      { MIGRATION_DB_USER: 'lighting_migrator' },
      'credentials must not be present in the HTTP runtime',
    ],
    [
      'database administrator password in HTTP runtime',
      { DB_ADMIN_PASSWORD: 'synthetic-forbidden' },
      'credentials must not be present in the HTTP runtime',
    ],
    [
      'short JWT secret',
      { JWT_SECRET: Buffer.from(Array.from({ length: 31 }, (_, index) => index)).toString('base64url') },
      'at least 32 bytes',
    ],
    ['JWT secret with a stray last character', { JWT_SECRET: `${strongJwt.slice(0, -1)}B` }, 'canonical base64url'],
    ['JWT secret in another alphabet', { JWT_SECRET: `${strongJwt}=` }, 'JWT_SECRET must be unpadded base64url'],
    ['JWT secret of one repeated byte', { JWT_SECRET: Buffer.alloc(32, 7).toString('base64url') }, 'repeated-byte'],
    [
      'a secret given twice',
      { DB_PASSWORD_FILE: '/synthetic/db-secret' },
      'Set either DB_PASSWORD or DB_PASSWORD_FILE',
    ],
    [
      'a secret file that is not there',
      { DB_PASSWORD: undefined, DB_PASSWORD_FILE: '/synthetic/db-secret' },
      'DB_PASSWORD_FILE could not be read',
    ],
    ['a port that is not a number', { PORT: '30x' }, 'PORT must be an integer'],
    ['a port out of range', { PORT: '65536' }, 'PORT is outside'],
    ['an address that is not one', { PUBLIC_ORIGIN: 'mapa' }, 'PUBLIC_ORIGIN is invalid'],
    ['default JWT secret', { JWT_SECRET: 'dev-only-change-in-production' }, 'JWT_SECRET must'],
  ])('rejects %s and says which setting is wrong', (_case, overrides, reason) => {
    expect(() => createRuntimeConfig(productionEnv(overrides))).toThrow(reason);
  });

  describe('mail server for the e-mail codes', () => {
    const mail = { NODE_ENV: 'test', SMTP_HOST: 'smtp.example.test', MAIL_FROM: 'lighting@example.test' };

    it('is optional and known even while the codes are off, so an admin can switch them on', () => {
      expect(createRuntimeConfig({ NODE_ENV: 'test' }).emailVerification).toEqual({ enabled: false, smtp: undefined });
      expect(createRuntimeConfig(mail).emailVerification).toEqual({
        enabled: false,
        smtp: { host: 'smtp.example.test', port: 587, user: '', password: '', from: 'lighting@example.test' },
      });
      expect(
        createRuntimeConfig({ ...mail, SMTP_PORT: '465', SMTP_USER: 'lighting', SMTP_PASSWORD: 'synthetic' })
          .emailVerification.smtp,
      ).toMatchObject({ port: 465, user: 'lighting', password: 'synthetic' });
    });

    it.each([
      ['no sender', { MAIL_FROM: '' }, /MAIL_FROM/],
      ['a sender that is not one address', { MAIL_FROM: 'a@example.test, b@example.test' }, /MAIL_FROM/],
      ['a user without a password', { SMTP_USER: 'lighting' }, /SMTP_PASSWORD/],
      ['a wrong port', { SMTP_PORT: 'smtp' }, /SMTP_PORT/],
    ])('refuses to start with %s', (_case, overrides, reason) => {
      expect(() => createRuntimeConfig({ ...mail, ...overrides })).toThrow(reason);
    });

    it('is required, with a strong signing secret, when the codes are on from the start', () => {
      const on = { ...mail, EMAIL_VERIFICATION_ENABLED: 'true', JWT_SECRET: strongJwt };
      expect(createRuntimeConfig(on).emailVerification.enabled).toBe(true);
      expect(() => createRuntimeConfig({ ...on, SMTP_HOST: '' })).toThrow(/SMTP_HOST/);
      expect(() => createRuntimeConfig({ ...on, JWT_SECRET: 'dev-only-change-in-production' })).toThrow(/JWT_SECRET/);
      expect(() => createRuntimeConfig({ ...on, EMAIL_VERIFICATION_ENABLED: 'yes' })).toThrow(
        /EMAIL_VERIFICATION_ENABLED/,
      );
    });
  });

  describe('sending to AUSEMIO', () => {
    it('goes to the city form unless another https address is set', () => {
      expect(createRuntimeConfig(productionEnv()).ausemio.submitUrl).toBe('https://kosice.ausem.io/public_issues');
      expect(
        createRuntimeConfig(productionEnv({ AUSEMIO_SUBMIT_URL: 'https://receiver.example.test/x' })).ausemio.submitUrl,
      ).toBe('https://receiver.example.test/x');
      expect(() =>
        createRuntimeConfig(productionEnv({ AUSEMIO_SUBMIT_URL: 'http://kosice.ausem.io/public_issues' })),
      ).toThrow(/AUSEMIO_SUBMIT_URL/);
    });

    it.each([
      ['SEND_REAL_REPORTS', true],
      ['true', false],
      ['', false],
      [undefined, false],
    ])('is permitted by AUSEMIO_LIVE_CONFIRM=%s: %s', (value, allowed) => {
      expect(createRuntimeConfig(productionEnv({ AUSEMIO_LIVE_CONFIRM: value })).ausemio.allowed).toBe(allowed);
    });
  });

  it('reads the settings without writing into the log of the server', async () => {
    const outputs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(process.stderr, 'write')];
    vi.resetModules();
    await import('../../src/config/index.js');
    for (const output of outputs) expect(output).not.toHaveBeenCalled();
  });

  it('allows development configuration without applying production-only gates', () => {
    const config = createRuntimeConfig({ NODE_ENV: 'development' });
    expect(config.nodeEnv).toBe('development');
  });
});
