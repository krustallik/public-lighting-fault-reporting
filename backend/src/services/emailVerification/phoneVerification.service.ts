import type { PoolClient } from 'pg';
import { normalizePhone } from '../../utils/phone.js';
import {
  EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
  EMAIL_OTP_TTL_SECONDS,
  EmailVerificationCrypto,
} from './emailVerificationCrypto.js';
import type { SmsVerificationProvider } from './smsVerificationProvider.js';
import type { EmailVerificationStore } from './types.js';

/**
 * Reuses the keyed-digest verification store with HMAC domain separation (`phone` vs `email`),
 * so SMS codes obey the exact same TTL, cooldown, attempt, and single-use consumption guarantees.
 */
export class PhoneVerificationService {
  constructor(
    private readonly store: EmailVerificationStore,
    private readonly provider: SmsVerificationProvider,
    private readonly crypto: EmailVerificationCrypto,
  ) {}

  async requestCode(input: {
    phone: string;
    intentId?: string;
    ipAddress: string;
    locale: 'sk' | 'en';
  }): Promise<
    | { status: 'sent'; intentId: string; expiresInSeconds: number; retryAfterSeconds: number }
    | { status: 'rate_limited' | 'cooldown'; retryAfterSeconds: number }
    | { status: 'send_limit' | 'expired' | 'not_found' }
    | { status: 'delivery_failed' }
    | { status: 'invalid_phone' }
  > {
    const phone = normalizePhone(input.phone);
    if (!phone) return { status: 'invalid_phone' };
    const intentId = input.intentId ?? this.crypto.createIntentId();
    const phoneDigest = this.crypto.phoneDigest(phone);
    const otp = this.crypto.createCode();
    const otpDigest = this.crypto.otpDigest(intentId, phoneDigest, otp);
    const challenge = {
      intentId,
      emailDigest: phoneDigest,
      otpDigest,
      ipDigest: this.crypto.phoneIpDigest(input.ipAddress),
    };

    if (input.intentId) {
      const resend = await this.store.resendChallenge(challenge);
      if (resend.status !== 'sent') return { ...resend };
    } else {
      const created = await this.store.createChallenge(challenge);
      if (created !== 'created') return created;
    }

    try {
      await this.provider.sendVerificationCode({ phone, code: otp, locale: input.locale });
    } catch {
      await this.store.deleteUndeliveredChallenge(intentId, otpDigest).catch(() => undefined);
      return { status: 'delivery_failed' };
    }

    return {
      status: 'sent',
      intentId,
      expiresInSeconds: EMAIL_OTP_TTL_SECONDS,
      retryAfterSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
    };
  }

  async verifyCode(input: { intentId: string; phone: string; code: string; ipAddress: string }): Promise<
    | { status: 'verified'; verificationToken: string; expiresInSeconds: number }
    | { status: 'rate_limited'; retryAfterSeconds: number }
    | {
        status: 'invalid' | 'attempts_exhausted' | 'expired' | 'already_verified' | 'not_found';
        attemptsRemaining?: number;
      }
    | { status: 'invalid_phone' }
  > {
    const phone = normalizePhone(input.phone);
    if (!phone) return { status: 'invalid_phone' };
    if (!/^\d{6}$/.test(input.code)) return { status: 'invalid', attemptsRemaining: undefined };
    const phoneDigest = this.crypto.phoneDigest(phone);
    const verificationToken = this.crypto.createVerificationToken();
    const result = await this.store.verifyChallenge({
      intentId: input.intentId,
      emailDigest: phoneDigest,
      ipDigest: this.crypto.phoneIpDigest(input.ipAddress),
      otpDigest: this.crypto.otpDigest(input.intentId, phoneDigest, input.code),
      verificationTokenDigest: this.crypto.verificationTokenDigest(input.intentId, phoneDigest, verificationToken),
    });
    return result.status === 'verified'
      ? { status: 'verified', verificationToken, expiresInSeconds: result.expiresInSeconds }
      : result;
  }

  async consumeSubmissionVerification(
    input: { phone: string; intentId: string; verificationToken: string },
    client?: PoolClient,
  ): Promise<boolean> {
    const phone = normalizePhone(input.phone);
    if (
      !phone ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.intentId) ||
      !/^[A-Za-z0-9_-]{43}$/.test(input.verificationToken)
    ) {
      return false;
    }
    const phoneDigest = this.crypto.phoneDigest(phone);
    return this.store.consumeVerification(
      input.intentId,
      phoneDigest,
      this.crypto.verificationTokenDigest(input.intentId, phoneDigest, input.verificationToken),
      client,
    );
  }
}
