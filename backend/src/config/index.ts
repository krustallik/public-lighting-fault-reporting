import dotenv from 'dotenv';
import { parseTrustedProxyCidrs } from '../security/clientAddress.js';
import { port, required, secret, type Env } from './env.js';
import { smsSettings, type SmsSettings } from './sms.js';
import { smtpSettings, type SmtpSettings } from './smtp.js';

dotenv.config({ quiet: true });

const DEFAULT_JWT_SECRET = 'dev-only-change-in-production';
const DEFAULT_AUSEMIO_SUBMIT_URL = 'https://kosice.ausem.io/public_issues';
const DEFAULT_MAP_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
/** The literal that must be set, on purpose, before any real report leaves this server. */
const AUSEMIO_LIVE_CONFIRMATION = 'SEND_REAL_REPORTS';

export interface RuntimeConfig {
  port: number;
  nodeEnv: string;
  publicOrigin?: string;
  adminOrigin?: string;
  trustProxyCidrs: string[];
  jwtSecret: string;
  db: { host: string; port: number; database: string; user: string; password: string };
  /** `enabled` is only the value before an administrator uses the switch. */
  emailVerification: { enabled: boolean; smtp?: SmtpSettings };
  /** `enabled` is only the value before an administrator uses the switch. */
  phoneVerification: { enabled: boolean; sms?: SmsSettings };
  /** `allowed` permits the admin switch to send for real; the switch itself is off by default. */
  ausemio: { submitUrl: string; allowed: boolean };
  alerts: { email?: string };
  mapTiles: { url: string };
}

/** The address one of the two sites is served on, e.g. https://mapa.example.sk. */
function httpsOrigin(env: Env, name: string): string {
  const value = required(env, name);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} is invalid.`);
  }
  if (parsed.protocol !== 'https:' || parsed.href !== `${parsed.origin}/`) {
    throw new Error(`${name} must be a bare https:// address without a path.`);
  }
  return parsed.origin;
}

function assertJwtSecret(value: string): void {
  if (value === DEFAULT_JWT_SECRET || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('JWT_SECRET must be unpadded base64url.');
  }
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length < 32 || decoded.toString('base64url') !== value) {
    throw new Error('JWT_SECRET must encode at least 32 bytes as canonical base64url.');
  }
  if (decoded.every((byte) => byte === decoded[0])) {
    throw new Error('JWT_SECRET is an obviously weak repeated-byte value.');
  }
}

function assertProductionEnvironment(env: Env, jwtSecret: string, dbPassword: string): void {
  if (httpsOrigin(env, 'PUBLIC_ORIGIN') === httpsOrigin(env, 'ADMIN_ORIGIN')) {
    throw new Error('PUBLIC_ORIGIN and ADMIN_ORIGIN must be two different addresses.');
  }

  const proxyCidrs = parseTrustedProxyCidrs(env.TRUST_PROXY_CIDRS ?? '');
  if (proxyCidrs.length !== 1 || proxyCidrs[0].family !== 4 || proxyCidrs[0].prefix !== 32) {
    throw new Error('TRUST_PROXY_CIDRS must contain exactly one IPv4 /32 proxy address.');
  }

  required(env, 'DB_HOST');
  required(env, 'DB_NAME');
  if (required(env, 'DB_USER') !== 'lighting_runtime') {
    throw new Error('DB_USER must be the lighting_runtime role.');
  }
  if (!dbPassword.trim() || ['postgres', 'password'].includes(dbPassword)) {
    throw new Error('DB_PASSWORD must be a non-default runtime credential.');
  }
  assertJwtSecret(jwtSecret);

  // The web process must never hold the credentials that can change the schema or create the first administrator.
  if (
    Object.entries(env).some(
      ([key, value]) => value !== undefined && /^(MIGRATION_DB_|BOOTSTRAP_DB_|DB_ADMIN_)/.test(key),
    )
  ) {
    throw new Error(
      'Migration, bootstrap and database-administrator credentials must not be present in the HTTP runtime.',
    );
  }
}

export function createRuntimeConfig(env: Env): RuntimeConfig {
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';
  const jwtSecret = secret(env, 'JWT_SECRET') || DEFAULT_JWT_SECRET;
  const dbPassword = secret(env, 'DB_PASSWORD') || 'postgres';
  if (production) assertProductionEnvironment(env, jwtSecret, dbPassword);

  if (env.EMAIL_VERIFICATION_ENABLED && !['true', 'false'].includes(env.EMAIL_VERIFICATION_ENABLED)) {
    throw new Error('EMAIL_VERIFICATION_ENABLED must be exactly true or false.');
  }
  const emailVerificationEnabled = env.EMAIL_VERIFICATION_ENABLED === 'true';
  const smtp = smtpSettings(env);
  if (emailVerificationEnabled) {
    assertJwtSecret(jwtSecret);
    if (!smtp) throw new Error('SMTP_HOST is required when email verification is enabled.');
  }

  if (env.PHONE_VERIFICATION_ENABLED && !['true', 'false'].includes(env.PHONE_VERIFICATION_ENABLED)) {
    throw new Error('PHONE_VERIFICATION_ENABLED must be exactly true or false.');
  }
  const phoneVerificationEnabled = env.PHONE_VERIFICATION_ENABLED === 'true';
  const sms = smsSettings(env);
  if (phoneVerificationEnabled) {
    assertJwtSecret(jwtSecret);
    if (!sms) throw new Error('SMS_API_KEY is required when phone verification is enabled.');
  }

  const submitUrl = env.AUSEMIO_SUBMIT_URL?.trim() || DEFAULT_AUSEMIO_SUBMIT_URL;
  if (!/^https:\/\/[^\s/]+(\/\S*)?$/.test(submitUrl)) {
    throw new Error('AUSEMIO_SUBMIT_URL must be an https URL.');
  }

  const alertEmail = env.ALERT_EMAIL?.trim() || undefined;
  if (alertEmail && (!/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(alertEmail) || alertEmail.length > 254)) {
    throw new Error('ALERT_EMAIL must be a valid e-mail address.');
  }
  const mapTileUrl = env.MAP_TILE_URL?.trim() || DEFAULT_MAP_TILE_URL;

  return {
    port: port(env, 'PORT', 5000),
    nodeEnv,
    publicOrigin: production ? httpsOrigin(env, 'PUBLIC_ORIGIN') : env.PUBLIC_ORIGIN,
    adminOrigin: production ? httpsOrigin(env, 'ADMIN_ORIGIN') : env.ADMIN_ORIGIN,
    trustProxyCidrs: (env.TRUST_PROXY_CIDRS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    jwtSecret,
    db: {
      host: env.DB_HOST || 'localhost',
      port: port(env, 'DB_PORT', 5432),
      database: env.DB_NAME || 'lighting_faults',
      user: env.DB_USER || 'postgres',
      password: dbPassword,
    },
    emailVerification: { enabled: emailVerificationEnabled, smtp },
    phoneVerification: { enabled: phoneVerificationEnabled, sms },
    ausemio: { submitUrl, allowed: env.AUSEMIO_LIVE_CONFIRM === AUSEMIO_LIVE_CONFIRMATION },
    alerts: { email: alertEmail },
    mapTiles: { url: mapTileUrl },
  };
}

export const config = createRuntimeConfig(process.env);
