import nodemailer, { type Transporter } from 'nodemailer';
import type { SmtpSettings } from '../../config/smtp.js';

export interface VerificationEmail {
  email: string;
  code: string;
  locale: 'sk' | 'en';
}

export interface MailHealth {
  works: boolean;
  from: string;
  error: 'login' | 'connection' | 'other' | null;
}

export interface EmailVerificationProvider {
  sendVerificationCode(message: VerificationEmail): Promise<void>;
  sendAlertEmail?(to: string, subject: string, text: string): Promise<void>;
  checkHealth?(): Promise<MailHealth>;
}

export class EmailDeliveryError extends Error {
  constructor() {
    super('Email verification delivery failed.');
    this.name = 'EmailDeliveryError';
  }
}

const TIMEOUT_MS = 8_000;
const IMPLICIT_TLS_PORT = 465;

const COPY = {
  sk: {
    subject: 'Kód na potvrdenie e-mailu',
    text: (code: string) =>
      `Váš jednorazový kód na potvrdenie e-mailu je ${code}. Platí 10 minút. Ak ste oň nepožiadali, ignorujte túto správu.`,
  },
  en: {
    subject: 'Email verification code',
    text: (code: string) =>
      `Your one-time email verification code is ${code}. It expires in 10 minutes. If you did not request it, ignore this message.`,
  },
};

/** Any mail server that speaks SMTP. */
export class SmtpEmailVerificationProvider implements EmailVerificationProvider {
  private readonly transport: Transporter;

  constructor(private readonly settings: SmtpSettings) {
    const { host, port, user, password } = settings;
    this.transport = nodemailer.createTransport({
      host,
      port,
      secure: port === IMPLICIT_TLS_PORT,
      // The password never travels over an unencrypted connection.
      requireTLS: Boolean(user),
      auth: user ? { user, pass: password } : undefined,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    });
  }

  async sendVerificationCode({ email, code, locale }: VerificationEmail): Promise<void> {
    const { subject, text } = COPY[locale];
    try {
      // An address object is taken as one address; a string could be read as a list of them.
      await this.transport.sendMail({
        from: this.settings.from,
        to: { name: '', address: email },
        subject,
        text: text(code),
      });
    } catch {
      throw new EmailDeliveryError();
    }
  }

  async sendAlertEmail(to: string, subject: string, text: string): Promise<void> {
    await this.transport.sendMail({
      from: this.settings.from,
      to: { name: '', address: to },
      subject,
      text,
    });
  }

  async checkHealth(): Promise<MailHealth> {
    try {
      await this.transport.verify();
      return { works: true, from: this.settings.from, error: null };
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      const reason =
        code === 'EAUTH'
          ? 'login'
          : typeof code === 'string' && /^(ECONNECTION|ETIMEDOUT|ESOCKET|EDNS|ENOTFOUND|ECONNREFUSED)$/.test(code)
            ? 'connection'
            : 'other';
      return { works: false, from: this.settings.from, error: reason };
    }
  }
}
