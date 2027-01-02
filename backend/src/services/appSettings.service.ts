import type { Pool } from 'pg';
import { AppError } from '../utils/AppError.js';

const EMAIL_VERIFICATION_KEY = 'email_verification_enabled';
const PHONE_VERIFICATION_KEY = 'phone_verification_enabled';
const AUSEMIO_FORWARDING_KEY = 'ausemio_forwarding_enabled';
const CACHE_MS = 30_000;

export interface AppSettingsService {
  getEmailVerificationEnabled(): Promise<boolean>;
  /** Enabling needs a mail server (409 otherwise); disabling is always allowed. */
  setEmailVerificationEnabled(enabled: boolean, options: { mailConfigured: boolean }): Promise<void>;
  getPhoneVerificationEnabled(): Promise<boolean>;
  /** Enabling needs an SMS gateway (409 otherwise); disabling is always allowed. */
  setPhoneVerificationEnabled(enabled: boolean, options: { smsConfigured: boolean }): Promise<void>;
  /** Off until an admin switches it on. Read every time: switching off must work at once. */
  getAusemioForwardingEnabled(): Promise<boolean>;
  /** Enabling needs the server's permission (409 otherwise); disabling is always allowed. */
  setAusemioForwardingEnabled(enabled: boolean, options: { allowed: boolean }): Promise<void>;
}

export interface AppSettingsOptions {
  query: Pool['query'];
  /** Used while no value has been stored: the environment's `EMAIL_VERIFICATION_ENABLED`. */
  defaultEmailVerificationEnabled: boolean;
  /** Used while no value has been stored: the environment's `PHONE_VERIFICATION_ENABLED`. */
  defaultPhoneVerificationEnabled?: boolean;
  now?: () => number;
}

/** DB-backed switch with a short read cache; the setter invalidates the cache of this instance. */
export function createAppSettingsService(options: AppSettingsOptions): AppSettingsService {
  const now = options.now ?? Date.now;
  let cachedEmail: { value: boolean; expiresAt: number } | undefined;
  let cachedPhone: { value: boolean; expiresAt: number } | undefined;

  const read = async (key: string): Promise<unknown> => {
    const result = await options.query('SELECT value FROM app_settings WHERE key = $1', [key]);
    return (result.rows[0] as { value?: unknown } | undefined)?.value;
  };
  const write = async (key: string, value: boolean): Promise<void> => {
    await options.query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, JSON.stringify(value)],
    );
  };

  return {
    async getEmailVerificationEnabled() {
      if (cachedEmail && cachedEmail.expiresAt > now()) return cachedEmail.value;
      const stored = await read(EMAIL_VERIFICATION_KEY);
      const value = typeof stored === 'boolean' ? stored : options.defaultEmailVerificationEnabled;
      cachedEmail = { value, expiresAt: now() + CACHE_MS };
      return value;
    },

    async setEmailVerificationEnabled(enabled, { mailConfigured }) {
      if (enabled && !mailConfigured) {
        throw new AppError(409, 'Overenie e-mailu sa dá zapnúť až po nastavení odosielania e-mailov na serveri.');
      }
      await write(EMAIL_VERIFICATION_KEY, enabled);
      cachedEmail = { value: enabled, expiresAt: now() + CACHE_MS };
    },

    async getPhoneVerificationEnabled() {
      if (cachedPhone && cachedPhone.expiresAt > now()) return cachedPhone.value;
      const stored = await read(PHONE_VERIFICATION_KEY);
      const value = typeof stored === 'boolean' ? stored : (options.defaultPhoneVerificationEnabled ?? false);
      cachedPhone = { value, expiresAt: now() + CACHE_MS };
      return value;
    },

    async setPhoneVerificationEnabled(enabled, { smsConfigured }) {
      if (enabled && !smsConfigured) {
        throw new AppError(409, 'Overenie telefónu sa dá zapnúť až po nastavení SMS brány na serveri.');
      }
      await write(PHONE_VERIFICATION_KEY, enabled);
      cachedPhone = { value: enabled, expiresAt: now() + CACHE_MS };
    },

    async getAusemioForwardingEnabled() {
      return (await read(AUSEMIO_FORWARDING_KEY)) === true;
    },

    async setAusemioForwardingEnabled(enabled, { allowed }) {
      if (enabled && !allowed) {
        throw new AppError(
          409,
          'Odosielanie do AUSEMIO nie je na tomto serveri povolené. Povoliť ho môže správca servera.',
        );
      }
      await write(AUSEMIO_FORWARDING_KEY, enabled);
    },
  };
}
