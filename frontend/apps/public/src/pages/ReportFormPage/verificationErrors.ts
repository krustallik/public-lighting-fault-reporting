import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { EmailVerificationApiError } from '@/services/api';

/** Codes after which the sent code is of no use and the resident has to ask for a new one. */
const FINAL_CODES = {
  requesting: [
    'EMAIL_VERIFICATION_DELIVERY_UNAVAILABLE',
    'EMAIL_VERIFICATION_EXPIRED',
    'EMAIL_VERIFICATION_NOT_FOUND',
    'EMAIL_VERIFICATION_SEND_LIMIT',
    'PHONE_VERIFICATION_DELIVERY_UNAVAILABLE',
    'PHONE_VERIFICATION_EXPIRED',
    'PHONE_VERIFICATION_NOT_FOUND',
    'PHONE_VERIFICATION_SEND_LIMIT',
  ],
  verifying: [
    'EMAIL_VERIFICATION_EXPIRED',
    'EMAIL_VERIFICATION_NOT_FOUND',
    'EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED',
    'PHONE_VERIFICATION_EXPIRED',
    'PHONE_VERIFICATION_NOT_FOUND',
    'PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED',
  ],
};

export function endsVerification(during: keyof typeof FINAL_CODES, code: string): boolean {
  return FINAL_CODES[during].includes(code);
}

export function verificationErrorMessage(error: unknown, { form: t, validation }: ReportFormMessages): string {
  switch (error instanceof EmailVerificationApiError ? error.code : null) {
    case 'EMAIL_VERIFICATION_INVALID_EMAIL':
      return validation.invalidEmail;
    case 'PHONE_VERIFICATION_INVALID_PHONE':
      return validation.invalidPhone;
    case 'EMAIL_VERIFICATION_INVALID_CODE':
    case 'EMAIL_VERIFICATION_ALREADY_USED':
    case 'PHONE_VERIFICATION_INVALID_CODE':
    case 'PHONE_VERIFICATION_ALREADY_VERIFIED':
      return t.emailVerificationCodeInvalid;
    case 'EMAIL_VERIFICATION_EXPIRED':
    case 'PHONE_VERIFICATION_EXPIRED':
      return t.emailVerificationExpired;
    case 'EMAIL_VERIFICATION_RATE_LIMITED':
    case 'EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED':
    case 'EMAIL_VERIFICATION_SEND_LIMIT':
    case 'EMAIL_VERIFICATION_RESEND_COOLDOWN':
    case 'PHONE_VERIFICATION_RATE_LIMITED':
    case 'PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED':
    case 'PHONE_VERIFICATION_SEND_LIMIT':
    case 'PHONE_VERIFICATION_RESEND_COOLDOWN':
      return t.emailVerificationRateLimited;
    case 'PHONE_VERIFICATION_DELIVERY_UNAVAILABLE':
    case 'PHONE_VERIFICATION_UNAVAILABLE':
      return t.phoneVerificationGenericError;
    default:
      return t.emailVerificationGenericError;
  }
}
