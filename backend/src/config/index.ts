import dotenv from 'dotenv';
import { readFileSync } from 'node:fs';
import { loadRuntimeDotenv } from './dotenvPolicy.js';
import { parseTrustedProxyCidrs } from '../security/clientAddress.js';

loadRuntimeDotenv(process.env, () => dotenv.config());

export const PRODUCTION_PUBLIC_ORIGIN =
  'https://mapa-svietidiel.sk';
export const PRODUCTION_ADMIN_ORIGIN =
  'https://panel.mapa-svietidiel.sk';

const DEFAULT_JWT_SECRET = 'dev-only-change-in-production';

export interface RuntimeConfig {
  port: number;
  nodeEnv: string;
  localUatSecureCookies: boolean;
  corsOrigin: string;
  publicOrigin?: string;
  adminOrigin?: string;
  trustProxyCidrs: string[];
  jwtSecret: string;
  db: { host: string; port: number; database: string; user: string; password: string };
  aussemio: { baseUrl: string; apiKey: string; testMode: boolean; locale: string };
  emailVerification: {
    enabled: boolean;
    resendApiKey: string;
    resendFromEmail: string;
  };
  reportSubmissionMode: ReportSubmissionMode;
  /** Target of the guarded AUSEMIO submitter. `liveConfirm` is only ever non-empty when explicitly set. */
  ausemioSubmit: { url: string; liveConfirm: string };
}

export type ReportSubmissionMode = 'disabled' | 'local-persistence' | 'ausemio-dry-run' | 'ausemio-live';
const REPORT_SUBMISSION_MODES: readonly ReportSubmissionMode[] = ['disabled', 'local-persistence', 'ausemio-dry-run', 'ausemio-live'];
export const DEFAULT_AUSEMIO_SUBMIT_URL = 'https://kosice.ausem.io/public_issues';
const AUSEMIO_LIVE_CONFIRMATION = 'SEND_REAL_REPORTS';

function integer(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be an integer.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} is outside its allowed range.`);
  }
  return value;
}

function secret(env: Record<string, string | undefined>, name: string): string | undefined {
  const direct = env[name];
  const file = env[`${name}_FILE`];
  if (direct !== undefined && file !== undefined) {
    throw new Error(`Set either ${name} or ${name}_FILE, not both.`);
  }
  if (file !== undefined) {
    try {
      return readFileSync(file, 'utf8').replace(/[\r\n]+$/, '');
    } catch {
      throw new Error(`${name}_FILE could not be read.`);
    }
  }
  return direct;
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function assertExactHttpsOrigin(value: string, expected: string, name: string): void {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error(`${name} is invalid.`); }
  if (parsed.origin !== expected || parsed.href !== `${expected}/`) {
    throw new Error(`${name} must be exactly ${expected}.`);
  }
}

function assertJwtSecret(value: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('JWT_SECRET must be unpadded base64url.');
  }
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length < 32 || decoded.toString('base64url') !== value) {
    throw new Error('JWT_SECRET must encode at least 32 bytes as canonical base64url.');
  }
  if (decoded.every((byte) => byte === decoded[0])) {
    throw new Error('JWT_SECRET is an obviously weak repeated-byte value.');
  }
  if (
    value === DEFAULT_JWT_SECRET ||
    /^(.)\1{42,}$/.test(value) ||
    ['AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB']
      .includes(value)
  ) {
    throw new Error('JWT_SECRET is a known or obviously weak value.');
  }
}

function assertProductionEnvironment(
  env: Record<string, string | undefined>,
  values: {
    jwtSecret: string;
    dbPassword: string;
    trustProxyCidrs: string;
    emailVerificationEnabled: boolean;
  }
): void {
  if (env.NODE_ENV !== 'production') throw new Error('NODE_ENV must be exactly production.');
  assertExactHttpsOrigin(required(env, 'PUBLIC_ORIGIN'), PRODUCTION_PUBLIC_ORIGIN, 'PUBLIC_ORIGIN');
  assertExactHttpsOrigin(required(env, 'ADMIN_ORIGIN'), PRODUCTION_ADMIN_ORIGIN, 'ADMIN_ORIGIN');
  if (env.CORS_ORIGIN !== undefined) throw new Error('CORS_ORIGIN must be absent for same-origin production APIs.');

  const proxyCidrs = parseTrustedProxyCidrs(values.trustProxyCidrs);
  if (proxyCidrs.length !== 1 || proxyCidrs[0].family !== 4 || proxyCidrs[0].prefix !== 32) {
    throw new Error('TRUST_PROXY_CIDRS must contain exactly one IPv4 /32 proxy address.');
  }
  if (proxyCidrs[0].normalized !== '172.30.0.2') {
    throw new Error('TRUST_PROXY_CIDRS must identify the exact private Nginx proxy at 172.30.0.2.');
  }

  const dbHost = required(env, 'DB_HOST').toLowerCase();
  if (dbHost !== 'db') {
    throw new Error('DB_HOST must identify the private PostgreSQL Compose service "db".');
  }
  if (required(env, 'DB_PORT') !== '5432') {
    throw new Error('DB_PORT must be the private PostgreSQL service port 5432.');
  }
  required(env, 'DB_NAME');
  if (required(env, 'DB_USER') !== 'lighting_runtime') {
    throw new Error('DB_USER must be the lighting_runtime role.');
  }
  if (!values.dbPassword.trim() || ['postgres', 'password', 'dev-only-change-in-production'].includes(values.dbPassword)) {
    throw new Error('DB_PASSWORD must be a non-default runtime credential.');
  }
  assertJwtSecret(values.jwtSecret);

  if (env.NOMINATIM_AUTO_GEOCODE !== 'false') {
    throw new Error('NOMINATIM_AUTO_GEOCODE must remain false in production.');
  }
  if (env.LOCAL_TEST_SUBMIT_ENABLED !== 'false') {
    throw new Error('LOCAL_TEST_SUBMIT_ENABLED must remain false in production.');
  }
  if (!REPORT_SUBMISSION_MODES.includes(env.REPORT_SUBMISSION_MODE as ReportSubmissionMode)) {
    throw new Error(`REPORT_SUBMISSION_MODE must be explicitly one of: ${REPORT_SUBMISSION_MODES.join(', ')}.`);
  }
  if (env.AUSEMIO_API_KEY?.trim()) {
    throw new Error('AUSEMIO_API_KEY must be absent while AUSEMIO is on hold.');
  }
  if (env.ADMIN_INITIAL_PASSWORD !== undefined) {
    throw new Error('ADMIN_INITIAL_PASSWORD must be absent from production runtime.');
  }
  const forbiddenPrefixes = [
    'MIGRATION_DB_', 'BOOTSTRAP_DB_',
    'BACKUP_DB_', 'RETENTION_DB_',
    'LIGHTING_BACKUP_', 'LIGHTING_RETENTION_',
    'DB_BACKUP_', 'DB_RETENTION_',
    'DB_LIGHTING_BACKUP_', 'DB_LIGHTING_RETENTION_',
    'DB_ADMIN_', 'DBA_',
  ];
  if (Object.entries(env).some(([key, value]) =>
    value !== undefined && forbiddenPrefixes.some((prefix) => key.startsWith(prefix))
  )) {
    throw new Error('Migration, maintenance, and DBA credentials must not be present in the HTTP runtime.');
  }
}

export function createRuntimeConfig(env: Record<string, string | undefined>): RuntimeConfig {
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';
  if (env.LOCAL_UAT_MODE !== undefined && env.LOCAL_UAT_MODE !== 'true' && env.LOCAL_UAT_MODE !== 'false') {
    throw new Error('LOCAL_UAT_MODE must be exactly true or false.');
  }
  const localUatMode = env.LOCAL_UAT_MODE === 'true';
  if (localUatMode && nodeEnv !== 'development') {
    throw new Error('LOCAL_UAT_MODE is available only in development.');
  }
  if (env.LOCAL_UAT_SECURE_COOKIES !== undefined &&
    (env.LOCAL_UAT_SECURE_COOKIES !== 'true' || !localUatMode || env.LOCAL_UAT_CONTAINER_MODE !== 'true')) {
    throw new Error('LOCAL_UAT_SECURE_COOKIES is available only in container local UAT.');
  }
  const jwtSecret = secret(env, 'JWT_SECRET') || DEFAULT_JWT_SECRET;
  const dbPassword = secret(env, 'DB_PASSWORD') || 'postgres';
  const emailVerificationFlag = env.EMAIL_VERIFICATION_ENABLED;
  if (emailVerificationFlag !== undefined && emailVerificationFlag !== 'true' && emailVerificationFlag !== 'false') {
    throw new Error('EMAIL_VERIFICATION_ENABLED must be exactly true or false.');
  }
  const emailVerificationEnabled = emailVerificationFlag === 'true';
  // The flag is only the initial default (the admin switch decides at runtime), so a configured key is always
  // exposed; an unreadable key file is fatal only when verification is switched on from the start.
  let resendApiKey = '';
  try {
    resendApiKey = secret(env, 'RESEND_API_KEY')?.trim() || '';
  } catch (error) {
    if (emailVerificationEnabled) throw error;
  }
  const resendFromEmail = env.RESEND_FROM_EMAIL?.trim() || '';
  if (emailVerificationEnabled) {
    assertJwtSecret(jwtSecret);
    if (!localUatMode && !resendApiKey) throw new Error('RESEND_API_KEY is required when email verification is enabled.');
    if (!localUatMode && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resendFromEmail) || resendFromEmail.length > 254)) {
      throw new Error('RESEND_FROM_EMAIL must be a valid sender email when email verification is enabled.');
    }
  }
  const trustProxyCidrs = env.TRUST_PROXY_CIDRS || '';

  if (production) {
    assertProductionEnvironment(env, {
      jwtSecret, dbPassword, trustProxyCidrs, emailVerificationEnabled,
    });
  }

  const reportSubmissionMode: ReportSubmissionMode =
    REPORT_SUBMISSION_MODES.find((mode) => mode === env.REPORT_SUBMISSION_MODE) ?? 'disabled';
  const submitUrl = env.AUSEMIO_SUBMIT_URL?.trim() || DEFAULT_AUSEMIO_SUBMIT_URL;
  if (!/^https:\/\/[^\s/]+(\/\S*)?$/.test(submitUrl)) {
    throw new Error('AUSEMIO_SUBMIT_URL must be an https URL.');
  }
  const liveConfirm = env.AUSEMIO_LIVE_CONFIRM ?? '';
  if (reportSubmissionMode === 'ausemio-live' && liveConfirm !== AUSEMIO_LIVE_CONFIRMATION) {
    throw new Error(`REPORT_SUBMISSION_MODE=ausemio-live requires AUSEMIO_LIVE_CONFIRM=${AUSEMIO_LIVE_CONFIRMATION}.`);
  }

  const config: RuntimeConfig = {
    port: integer(env, 'PORT', 5000),
    nodeEnv,
    localUatSecureCookies: env.LOCAL_UAT_SECURE_COOKIES === 'true',
    corsOrigin: production ? '' : env.CORS_ORIGIN || 'http://localhost:5173',
    publicOrigin: production ? PRODUCTION_PUBLIC_ORIGIN : env.PUBLIC_ORIGIN,
    adminOrigin: production ? PRODUCTION_ADMIN_ORIGIN : env.ADMIN_ORIGIN,
    trustProxyCidrs: trustProxyCidrs.split(',').map((value) => value.trim()).filter(Boolean),
    jwtSecret,
    db: {
      host: production ? required(env, 'DB_HOST') : env.DB_HOST || 'localhost',
      port: integer(env, 'DB_PORT', 5432),
      database: production ? required(env, 'DB_NAME') : env.DB_NAME || 'lighting_faults',
      user: production ? required(env, 'DB_USER') : env.DB_USER || 'postgres',
      password: dbPassword,
    },
    aussemio: {
      baseUrl: env.AUSEMIO_BASE_URL || 'https://kosice.ausemio.io/public_issues',
      apiKey: production ? '' : env.AUSEMIO_API_KEY || '',
      testMode: env.AUSEMIO_TEST_MODE !== 'false',
      locale: env.AUSEMIO_LOCALE || 'sk',
    },
    emailVerification: {
      enabled: emailVerificationEnabled,
      resendApiKey,
      resendFromEmail,
    },
    reportSubmissionMode,
    ausemioSubmit: { url: submitUrl, liveConfirm: reportSubmissionMode === 'ausemio-live' ? liveConfirm : '' },
  };
  return config;
}

export const config = createRuntimeConfig(process.env);
