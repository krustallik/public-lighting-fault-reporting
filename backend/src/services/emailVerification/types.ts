import type { PoolClient } from 'pg';

export interface VerificationRateKeys {
  emailDigest: Buffer;
  ipDigest: Buffer;
}

export interface NewEmailChallenge extends VerificationRateKeys {
  intentId: string;
  otpDigest: Buffer;
}

export type CreateChallengeResult = 'created' | { status: 'rate_limited'; retryAfterSeconds: number };
export type ResendChallengeResult =
  | { status: 'sent' }
  | { status: 'rate_limited'; retryAfterSeconds: number }
  | { status: 'cooldown'; retryAfterSeconds: number }
  | { status: 'send_limit' }
  | { status: 'expired' }
  | { status: 'not_found' };

export type VerifyChallengeResult =
  | { status: 'verified'; expiresInSeconds: number }
  | { status: 'rate_limited'; retryAfterSeconds: number }
  | { status: 'invalid'; attemptsRemaining: number }
  | { status: 'attempts_exhausted' }
  | { status: 'expired' }
  | { status: 'already_verified' }
  | { status: 'not_found' };

export interface VerifyChallengeInput extends VerificationRateKeys {
  intentId: string;
  otpDigest: Buffer;
  verificationTokenDigest: Buffer;
}

export interface EmailVerificationStore {
  createChallenge(challenge: NewEmailChallenge): Promise<CreateChallengeResult>;
  resendChallenge(challenge: NewEmailChallenge): Promise<ResendChallengeResult>;
  verifyChallenge(input: VerifyChallengeInput): Promise<VerifyChallengeResult>;
  deleteUndeliveredChallenge(intentId: string, otpDigest: Buffer): Promise<void>;
  consumeVerification(
    intentId: string,
    emailDigest: Buffer,
    tokenDigest: Buffer,
    client?: PoolClient,
  ): Promise<boolean>;
  cleanupExpired(): Promise<void>;
}
