import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { EmailVerificationApiError } from '@/services/api';

/** Codes after which the sent code is of no use and the resident has to ask for a new one. */
const FINAL_CODES = {
  requesting: [
    'EMAIL_VERIFICATION_DELIVERY_UNAVAILABLE',
    'EMAIL_VERIFICATION_EXPIRED',
    'EMAIL_VERIFICATION_NOT_FOUND',
    'EMAIL_VERIFICATION_SEND_LIMIT',
  ],
  verifying: [
    'EMAIL_VERIFICATION_EXPIRED',
    'EMAIL_VERIFICATION_NOT_FOUND',
    'EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED',
  ],
};

export function endsVerification(during: keyof typeof FINAL_CODES, code: string): boolean {
  return FINAL_CODES[during].includes(code);
}

export function verificationErrorMessage(error: unknown, { form: t, validation }: ReportFormMessages): string {
  switch (error instanceof EmailVerificationApiError ? error.code : null) {
    case 'EMAIL_VERIFICATION_INVALID_EMAIL':
      return validation.invalidEmail;
    case 'EMAIL_VERIFICATION_INVALID_CODE':
    case 'EMAIL_VERIFICATION_ALREADY_USED':
      return t.emailVerificationCodeInvalid;
    case 'EMAIL_VERIFICATION_EXPIRED':
      return t.emailVerificationExpired;
    case 'EMAIL_VERIFICATION_RATE_LIMITED':
    case 'EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED':
    case 'EMAIL_VERIFICATION_SEND_LIMIT':
    case 'EMAIL_VERIFICATION_RESEND_COOLDOWN':
      return t.emailVerificationRateLimited;
    default:
      return t.emailVerificationGenericError;
  }
}
