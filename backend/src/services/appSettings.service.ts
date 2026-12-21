import type { Pool } from 'pg';
import { AppError } from '../utils/AppError.js';

const EMAIL_VERIFICATION_KEY = 'email_verification_enabled';
const CACHE_MS = 30_000;

export interface AppSettingsService {
  getEmailVerificationEnabled(): Promise<boolean>;
  /** Enabling needs a configured Resend key (409 otherwise); disabling is always allowed. */
  setEmailVerificationEnabled(enabled: boolean, options: { resendConfigured: boolean }): Promise<void>;
}

export interface AppSettingsOptions {
  query: Pool['query'];
  /** Used while no value has been stored: the environment's `EMAIL_VERIFICATION_ENABLED`. */
  defaultEmailVerificationEnabled: boolean;
  now?: () => number;
}

/** DB-backed switch with a short read cache; the setter invalidates the cache of this instance. */
export function createAppSettingsService(options: AppSettingsOptions): AppSettingsService {
  const now = options.now ?? Date.now;
  let cached: { value: boolean; expiresAt: number } | undefined;

  return {
    async getEmailVerificationEnabled() {
      if (cached && cached.expiresAt > now()) return cached.value;
      const result = await options.query('SELECT value FROM app_settings WHERE key = $1', [EMAIL_VERIFICATION_KEY]);
      const stored = (result.rows[0] as { value?: unknown } | undefined)?.value;
      const value = typeof stored === 'boolean' ? stored : options.defaultEmailVerificationEnabled;
      cached = { value, expiresAt: now() + CACHE_MS };
      return value;
    },

    async setEmailVerificationEnabled(enabled, { resendConfigured }) {
      if (enabled && !resendConfigured) {
        throw new AppError(409, 'Overenie e-mailu nie je možné zapnúť, kým nie je nastavený kľúč Resend (RESEND_API_KEY).');
      }
      await options.query(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [EMAIL_VERIFICATION_KEY, JSON.stringify(enabled)]
      );
      cached = { value: enabled, expiresAt: now() + CACHE_MS };
    },
  };
}
