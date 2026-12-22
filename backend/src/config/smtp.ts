import { port, secret, type Env } from './env.js';

/** The mail server that sends the e-mail codes. */
export interface SmtpSettings {
  host: string;
  port: number;
  /** Empty when the server accepts mail from this network without signing in. */
  user: string;
  password: string;
  from: string;
}

/** Undefined when no mail server is set: the codes then cannot be switched on in the admin. */
export function smtpSettings(env: Env): SmtpSettings | undefined {
  const host = env.SMTP_HOST?.trim();
  if (!host) return undefined;
  const from = env.MAIL_FROM?.trim() ?? '';
  if (!/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(from) || from.length > 254) {
    throw new Error('MAIL_FROM must be the e-mail address the codes are sent from.');
  }
  const user = env.SMTP_USER?.trim() ?? '';
  const password = secret(env, 'SMTP_PASSWORD') ?? '';
  if (user && !password) throw new Error('SMTP_PASSWORD is required when SMTP_USER is set.');
  return { host, port: port(env, 'SMTP_PORT', 587), user, password, from };
}
