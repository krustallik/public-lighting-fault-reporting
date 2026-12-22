import { describe, expect, it } from 'vitest';
import {
  EmailVerificationCrypto,
  EMAIL_OTP_TTL_SECONDS,
} from '../../src/services/emailVerification/emailVerificationCrypto.js';

const strongKey = Buffer.from(Array.from({ length: 32 }, (_, index) => ((index * 17 + 11) % 255) + 1)).toString(
  'base64url',
);

describe('email verification cryptography', () => {
  it('needs a key', () => {
    expect(() => new EmailVerificationCrypto('')).toThrow('Email verification key is required.');
  });

  it('generates six digit codes and keyed digests bound to address and intent', () => {
    const crypto = new EmailVerificationCrypto(strongKey);
    const code = crypto.createCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(EMAIL_OTP_TTL_SECONDS).toBe(600);
    const emailDigest = crypto.emailDigest('Resident@example.test');
    expect(emailDigest).toEqual(crypto.emailDigest(' resident@EXAMPLE.test '));
    expect(crypto.otpDigest('intent-one', emailDigest, code)).not.toEqual(
      crypto.otpDigest('intent-two', emailDigest, code),
    );
    expect(crypto.otpDigest('intent-one', emailDigest, code)).not.toEqual(
      crypto.otpDigest('intent-one', crypto.emailDigest('other@example.test'), code),
    );
    expect(crypto.verificationTokenDigest('intent-one', emailDigest, code)).not.toEqual(
      crypto.otpDigest('intent-one', emailDigest, code),
    );
  });
});
