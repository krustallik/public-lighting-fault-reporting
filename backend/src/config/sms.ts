import { secret, type Env } from './env.js';

const DEFAULT_SMS_API_URL = 'https://gateway.seven.io/api/sms';
const DEFAULT_SMS_FROM = 'Kosice';

/** HTTP SMS gateway (seven.io) used to send one-time verification codes. */
export interface SmsSettings {
  apiKey: string;
  from: string;
  apiUrl: string;
}

/** Undefined when no SMS gateway key is configured: SMS OTP cannot be switched on in the admin. */
export function smsSettings(env: Env): SmsSettings | undefined {
  const apiKey = secret(env, 'SMS_API_KEY')?.trim();
  if (!apiKey) return undefined;
  const from = (env.SMS_FROM?.trim() || DEFAULT_SMS_FROM).slice(0, 11);
  const apiUrl = env.SMS_API_URL?.trim() || DEFAULT_SMS_API_URL;
  if (!/^https?:\/\/[^\s/]+(\/\S*)?$/.test(apiUrl)) {
    throw new Error('SMS_API_URL must be an http(s) URL.');
  }
  return { apiKey, from, apiUrl };
}
