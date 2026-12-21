import type {
  EmailVerificationProvider,
  VerificationEmail,
} from '../../src/services/emailVerificationProvider.js';

export class LocalUatEmailProvider implements EmailVerificationProvider {
  private message: { code: string; locale: VerificationEmail['locale']; sentAt: string } | undefined;
  private rejectNext = false;

  async sendVerificationCode(message: VerificationEmail): Promise<void> {
    if (this.rejectNext) {
      this.rejectNext = false;
      throw new Error('Local UAT fake email delivery failure.');
    }
    this.message = { code: message.code, locale: message.locale, sentAt: new Date().toISOString() };
  }

  latest(): Readonly<{ code: string; locale: VerificationEmail['locale']; sentAt: string }> | undefined {
    return this.message;
  }

  failNextDelivery(): void {
    this.rejectNext = true;
  }
}
