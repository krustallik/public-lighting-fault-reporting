import type { SmsSettings } from '../../config/sms.js';

export interface VerificationSms {
  phone: string;
  code: string;
  locale: 'sk' | 'en';
}

export interface SmsHealth {
  works: boolean;
  balance: number | null;
  currency: string;
  from: string;
  error: 'auth' | 'credit' | 'connection' | 'other' | null;
}

export interface SmsVerificationProvider {
  sendVerificationCode(message: VerificationSms): Promise<void>;
  checkHealth?(): Promise<SmsHealth>;
}

class SmsDeliveryError extends Error {
  constructor() {
    super('SMS verification delivery failed.');
    this.name = 'SmsDeliveryError';
  }
}

const TIMEOUT_MS = 10_000;

/** Pure GSM-7 ASCII within one SMS segment (<= 160 chars). */
export function smsVerificationText(code: string, locale: 'sk' | 'en'): string {
  return locale === 'en'
    ? `Kosice lighting verification code: ${code}. Valid for 10 minutes.`
    : `Kod na overenie hlasenia Kosice: ${code}. Plati 10 minut.`;
}

function balanceUrl(apiUrl: string): string {
  const url = new URL(apiUrl);
  url.pathname = url.pathname.replace(/\/sms\/?$/, '/balance');
  if (!url.pathname.endsWith('/balance')) url.pathname = '/api/balance';
  url.search = '';
  return url.toString();
}

export async function checkSevenSmsHealth(settings: SmsSettings): Promise<SmsHealth> {
  try {
    const response = await fetch(balanceUrl(settings.apiUrl), {
      method: 'GET',
      headers: { 'X-Api-Key': settings.apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
      return { works: false, balance: null, currency: 'EUR', from: settings.from, error: 'auth' };
    }
    if (!response.ok) {
      return { works: false, balance: null, currency: 'EUR', from: settings.from, error: 'other' };
    }
    const body = (await response.json()) as { amount?: unknown; currency?: unknown } | string | number;
    if (typeof body === 'string' && body.trim() === '900') {
      return { works: false, balance: null, currency: 'EUR', from: settings.from, error: 'auth' };
    }
    const amount = typeof body === 'number' ? body : Number((body as { amount?: unknown })?.amount);
    const currency =
      typeof body === 'object' && body !== null && typeof body.currency === 'string' ? body.currency : 'EUR';
    if (!Number.isFinite(amount)) {
      return { works: false, balance: null, currency, from: settings.from, error: 'other' };
    }
    return {
      works: amount > 0,
      balance: Math.round(amount * 100) / 100,
      currency,
      from: settings.from,
      error: amount > 0 ? null : 'credit',
    };
  } catch {
    return { works: false, balance: null, currency: 'EUR', from: settings.from, error: 'connection' };
  }
}

/** Sends one-time verification SMS via seven.io REST API. */
export class SevenSmsVerificationProvider implements SmsVerificationProvider {
  constructor(private readonly settings: SmsSettings) {}

  async sendVerificationCode({ phone, code, locale }: VerificationSms): Promise<void> {
    let response: Response;
    try {
      response = await fetch(this.settings.apiUrl, {
        method: 'POST',
        headers: {
          'X-Api-Key': this.settings.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          to: phone,
          from: this.settings.from,
          text: smsVerificationText(code, locale),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SmsDeliveryError();
    }
    if (!response.ok) throw new SmsDeliveryError();
    const body = (await response.json().catch(() => null)) as { success?: string | number } | null;
    if (String(body?.success ?? '') !== '100') throw new SmsDeliveryError();
  }

  async checkHealth(): Promise<SmsHealth> {
    return checkSevenSmsHealth(this.settings);
  }
}
