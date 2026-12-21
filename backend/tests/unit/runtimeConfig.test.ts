import { describe, expect, it } from 'vitest';
import { PRODUCTION_ADMIN_ORIGIN, PRODUCTION_PUBLIC_ORIGIN, createRuntimeConfig } from '../../src/config/index.js';

const strongJwt = Buffer.from([
  19, 203, 44, 91, 7, 166, 230, 51, 116, 9, 189, 64, 233, 18, 143, 78,
  91, 4, 172, 225, 36, 105, 252, 11, 147, 55, 204, 63, 18, 171, 99, 240,
]).toString('base64url');

function productionEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    PUBLIC_ORIGIN: PRODUCTION_PUBLIC_ORIGIN,
    ADMIN_ORIGIN: PRODUCTION_ADMIN_ORIGIN,
    TRUST_PROXY_CIDRS: '172.30.0.2/32',
    DB_HOST: 'db',
    DB_PORT: '5432',
    DB_NAME: 'lighting_faults',
    DB_USER: 'lighting_runtime',
    DB_PASSWORD: 'synthetic-runtime-password-for-tests',
    JWT_SECRET: strongJwt,
    NOMINATIM_AUTO_GEOCODE: 'false',
    LOCAL_TEST_SUBMIT_ENABLED: 'false',
    REPORT_SUBMISSION_MODE: 'disabled',
    ...overrides,
  };
}

describe('production runtime configuration boundary', () => {
  it('accepts exact approved origins and least-privilege runtime settings', () => {
    const config = createRuntimeConfig(productionEnv());
    expect(config.nodeEnv).toBe('production');
    expect(config.db.user).toBe('lighting_runtime');
    expect('geocoding' in config).toBe(false);
    expect('addressProvider' in config).toBe(false);
    expect('addressIpLimiter' in config).toBe(false);
  });

  it.each([
    ['unapproved public origin', { PUBLIC_ORIGIN: 'https://example.com' }],
    ['CORS configured for production', { CORS_ORIGIN: 'https://example.com' }],
    ['broad proxy trust', { TRUST_PROXY_CIDRS: '172.30.0.0/24' }],
    ['unexpected proxy address', { TRUST_PROXY_CIDRS: '172.30.0.3/32' }],
    ['external database host', { DB_HOST: 'db.example.com' }],
    ['unexpected database port', { DB_PORT: '15432' }],
    ['default database user', { DB_USER: 'postgres' }],
    ['default database password', { DB_PASSWORD: 'postgres' }],
    ['legacy inventory geocoding', { NOMINATIM_AUTO_GEOCODE: 'true' }],
    ['implicit inventory geocoding setting', { NOMINATIM_AUTO_GEOCODE: undefined }],
    ['local test sink', { LOCAL_TEST_SUBMIT_ENABLED: 'true' }],
    ['implicit local sink setting', { LOCAL_TEST_SUBMIT_ENABLED: undefined }],
    ['implicit report submission mode', { REPORT_SUBMISSION_MODE: undefined }],
    ['invalid report submission mode', { REPORT_SUBMISSION_MODE: 'ausemio' }],
    ['AUSEMIO credential', { AUSEMIO_API_KEY: 'synthetic-forbidden' }],
    ['bootstrap credential in HTTP runtime', { BOOTSTRAP_DB_PASSWORD: 'synthetic-forbidden' }],
    ['migration credential in HTTP runtime', { MIGRATION_DB_USER: 'lighting_migrator' }],
    ['backup credential in HTTP runtime', { BACKUP_DB_PASSWORD: 'synthetic-forbidden' }],
    ['backup file credential in HTTP runtime', { BACKUP_DB_PASSWORD_FILE: '/synthetic/backup-secret' }],
    ['DB-first backup file credential in HTTP runtime', { DB_BACKUP_PASSWORD_FILE: '/synthetic/backup-secret' }],
    ['retention credential in HTTP runtime', { RETENTION_DB_PASSWORD: 'synthetic-forbidden' }],
    ['retention file credential in HTTP runtime', { RETENTION_DB_PASSWORD_FILE: '/synthetic/retention-secret' }],
    ['DB-first retention file credential in HTTP runtime', { DB_RETENTION_PASSWORD_FILE: '/synthetic/retention-secret' }],
    ['backup role credential in HTTP runtime', { LIGHTING_BACKUP_PASSWORD_FILE: '/synthetic/backup-secret' }],
    ['retention role credential in HTTP runtime', { LIGHTING_RETENTION_PASSWORD_FILE: '/synthetic/retention-secret' }],
    ['DBA credential in HTTP runtime', { DB_ADMIN_PASSWORD_FILE: '/synthetic/dba-secret' }],
    ['direct DBA password in HTTP runtime', { DB_ADMIN_PASSWORD: 'synthetic-forbidden' }],
    ['DBA-prefixed credential in HTTP runtime', { DBA_CREDENTIAL_FILE: '/synthetic/dba-secret' }],
    ['default JWT secret', { JWT_SECRET: 'dev-only-change-in-production' }],
  ])('rejects %s', (_case, overrides) => {
    expect(() => createRuntimeConfig(productionEnv(overrides))).toThrow();
  });

  it('allows local PostgreSQL persistence only with Resend OTP configured', () => {
    const config = createRuntimeConfig(productionEnv({
      REPORT_SUBMISSION_MODE: 'local-persistence',
      EMAIL_VERIFICATION_ENABLED: 'true',
      RESEND_API_KEY: 're_test_provider_key',
      RESEND_FROM_EMAIL: 'reports@example.test',
    }));

    expect(config.reportSubmissionMode).toBe('local-persistence');
    expect(config.emailVerification.enabled).toBe(true);
    expect(config.emailVerification.resendApiKey).toBe('re_test_provider_key');
  });

  it('allows local persistence without email verification: the OTP switch is a runtime setting now', () => {
    const config = createRuntimeConfig(productionEnv({ REPORT_SUBMISSION_MODE: 'local-persistence' }));
    expect(config.reportSubmissionMode).toBe('local-persistence');
    expect(config.emailVerification.enabled).toBe(false);
  });

  it('exposes a configured Resend key even while the initial flag is off, so an admin can switch it on', () => {
    const config = createRuntimeConfig({
      NODE_ENV: 'test',
      RESEND_API_KEY: 'synthetic-resend-key',
      RESEND_FROM_EMAIL: 'lighting@example.test',
    });
    expect(config.emailVerification).toEqual({
      enabled: false, resendApiKey: 'synthetic-resend-key', resendFromEmail: 'lighting@example.test',
    });
  });

  describe('AUSEMIO submission modes', () => {
    it('defaults the submit URL to the real public form endpoint and never to live', () => {
      const config = createRuntimeConfig(productionEnv({ REPORT_SUBMISSION_MODE: 'ausemio-dry-run' }));
      expect(config.reportSubmissionMode).toBe('ausemio-dry-run');
      expect(config.ausemioSubmit).toEqual({ url: 'https://kosice.ausem.io/public_issues', liveConfirm: '' });
      expect(createRuntimeConfig({ NODE_ENV: 'test' }).reportSubmissionMode).toBe('disabled');
    });

    it('rejects live mode unless AUSEMIO_LIVE_CONFIRM is exactly SEND_REAL_REPORTS, in production and elsewhere', () => {
      expect(() => createRuntimeConfig(productionEnv({ REPORT_SUBMISSION_MODE: 'ausemio-live' }))).toThrow(/AUSEMIO_LIVE_CONFIRM/);
      expect(() => createRuntimeConfig(productionEnv({ REPORT_SUBMISSION_MODE: 'ausemio-live', AUSEMIO_LIVE_CONFIRM: 'true' })))
        .toThrow(/AUSEMIO_LIVE_CONFIRM/);
      expect(() => createRuntimeConfig({ NODE_ENV: 'development', REPORT_SUBMISSION_MODE: 'ausemio-live' })).toThrow(/AUSEMIO_LIVE_CONFIRM/);

      const live = createRuntimeConfig(productionEnv({
        REPORT_SUBMISSION_MODE: 'ausemio-live', AUSEMIO_LIVE_CONFIRM: 'SEND_REAL_REPORTS',
      }));
      expect(live.reportSubmissionMode).toBe('ausemio-live');
      expect(live.ausemioSubmit.liveConfirm).toBe('SEND_REAL_REPORTS');
    });

    it('only accepts an https submit URL, and a stray confirmation does not turn another mode live', () => {
      expect(() => createRuntimeConfig(productionEnv({
        REPORT_SUBMISSION_MODE: 'ausemio-dry-run', AUSEMIO_SUBMIT_URL: 'http://kosice.ausem.io/public_issues',
      }))).toThrow(/AUSEMIO_SUBMIT_URL/);
      expect(createRuntimeConfig(productionEnv({
        REPORT_SUBMISSION_MODE: 'disabled', AUSEMIO_LIVE_CONFIRM: 'SEND_REAL_REPORTS',
      })).reportSubmissionMode).toBe('disabled');
    });
  });

  it('allows development configuration without applying production-only gates', () => {
    const config = createRuntimeConfig({ NODE_ENV: 'development' });
    expect(config.nodeEnv).toBe('development');
    expect(config.emailVerification).toEqual({ enabled: false, resendApiKey: '', resendFromEmail: '' });
  });

  it('keeps Resend credentials optional while disabled and requires them when enabled', () => {
    const disabled = createRuntimeConfig({
      NODE_ENV: 'test',
      RESEND_API_KEY_FILE: 'missing-file-must-not-be-read-when-disabled',
    });
    expect(disabled.emailVerification.enabled).toBe(false);
    expect(() => createRuntimeConfig({ NODE_ENV: 'test', EMAIL_VERIFICATION_ENABLED: 'yes' }))
      .toThrow(/EMAIL_VERIFICATION_ENABLED/);
    expect(() => createRuntimeConfig({ NODE_ENV: 'test', EMAIL_VERIFICATION_ENABLED: 'true', JWT_SECRET: strongJwt }))
      .toThrow(/RESEND_API_KEY/);
    expect(() => createRuntimeConfig({
      NODE_ENV: 'test',
      EMAIL_VERIFICATION_ENABLED: 'true',
      RESEND_API_KEY: 'synthetic-resend-key',
      RESEND_FROM_EMAIL: 'lighting@example.test',
      JWT_SECRET: 'dev-only-change-in-production',
    })).toThrow(/JWT_SECRET/);
    const enabled = createRuntimeConfig({
      NODE_ENV: 'test',
      EMAIL_VERIFICATION_ENABLED: 'true',
      RESEND_API_KEY: 'synthetic-resend-key',
      RESEND_FROM_EMAIL: 'lighting@example.test',
      JWT_SECRET: strongJwt,
    });
    expect(enabled.emailVerification).toEqual({
      enabled: true,
      resendApiKey: 'synthetic-resend-key',
      resendFromEmail: 'lighting@example.test',
    });
  });

  it('allows the development-only local UAT fake provider without Resend credentials', () => {
    const localUat = createRuntimeConfig({
      NODE_ENV: 'development',
      LOCAL_UAT_MODE: 'true',
      EMAIL_VERIFICATION_ENABLED: 'true',
      JWT_SECRET: strongJwt,
    });
    expect(localUat.emailVerification).toEqual({ enabled: true, resendApiKey: '', resendFromEmail: '' });
    expect(() => createRuntimeConfig({
      NODE_ENV: 'test',
      LOCAL_UAT_MODE: 'true',
      EMAIL_VERIFICATION_ENABLED: 'true',
      JWT_SECRET: strongJwt,
    })).toThrow(/development/);
    expect(() => createRuntimeConfig({
      NODE_ENV: 'development',
      LOCAL_UAT_MODE: 'yes',
    })).toThrow(/LOCAL_UAT_MODE/);
  });

  it('permits secure local cookies only in the explicit container UAT mode', () => {
    const localUat = createRuntimeConfig({
      NODE_ENV: 'development', LOCAL_UAT_MODE: 'true', LOCAL_UAT_CONTAINER_MODE: 'true',
      LOCAL_UAT_SECURE_COOKIES: 'true',
    });
    expect(localUat.localUatSecureCookies).toBe(true);
    expect(() => createRuntimeConfig({
      NODE_ENV: 'development', LOCAL_UAT_SECURE_COOKIES: 'true',
    })).toThrow(/container local UAT/);
    expect(() => createRuntimeConfig({
      NODE_ENV: 'development', LOCAL_UAT_MODE: 'true', LOCAL_UAT_CONTAINER_MODE: 'false',
      LOCAL_UAT_SECURE_COOKIES: 'true',
    })).toThrow(/container local UAT/);
  });

  it('no longer needs or reads any address-provider or address-limiter setting in production', () => {
    const env = productionEnv();
    for (const key of Object.keys(env)) {
      expect(key).not.toMatch(/^(GEOAPIFY_|ADDRESS_IP_)/);
    }
    expect(() => createRuntimeConfig({
      ...env, GEOAPIFY_ENABLED: 'false', GEOAPIFY_API_KEY: '', ADDRESS_IP_MAX_KEYS: 'not-a-number',
    })).not.toThrow();
  });
});
