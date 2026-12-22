import type { Pool, PoolClient } from 'pg';
import { inTransaction } from '../../db/transaction.js';
import { cleanupTemporaryState } from './cleanup.js';
import {
  EMAIL_OTP_MAX_ATTEMPTS,
  EMAIL_OTP_MAX_SENDS,
  EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
  EMAIL_OTP_TTL_SECONDS,
  digestMatches,
} from './emailVerificationCrypto.js';
import { limitSending, limitVerifying } from './rateLimits.js';
import type {
  CreateChallengeResult,
  EmailVerificationStore,
  NewEmailChallenge,
  ResendChallengeResult,
  VerifyChallengeInput,
  VerifyChallengeResult,
} from './types.js';

type ChallengeKey = Pick<NewEmailChallenge, 'intentId' | 'emailDigest'>;

async function isExpired(client: PoolClient, { intentId, emailDigest }: ChallengeKey): Promise<boolean> {
  const { rows } = await client.query<{ is_expired: boolean }>(
    `SELECT expires_at <= clock_timestamp() AS is_expired
       FROM email_verification_challenges WHERE intent_id = $1 AND email_digest = $2`,
    [intentId, emailDigest],
  );
  return rows[0]?.is_expired ?? false;
}

/** Why a code cannot be checked any more. */
async function explainUnusable(
  client: PoolClient,
  { intentId, emailDigest }: ChallengeKey,
): Promise<'not_found' | 'expired' | 'already_verified' | 'attempts_exhausted'> {
  const {
    rows: [state],
  } = await client.query<{
    is_expired: boolean;
    verified_at: Date | null;
    consumed_at: Date | null;
    attempt_count: number;
  }>(
    `SELECT expires_at <= clock_timestamp() AS is_expired, verified_at, consumed_at, attempt_count
       FROM email_verification_challenges WHERE intent_id = $1 AND email_digest = $2`,
    [intentId, emailDigest],
  );
  if (!state) return 'not_found';
  if (state.is_expired) return 'expired';
  if (state.consumed_at || state.verified_at) return 'already_verified';
  return state.attempt_count >= EMAIL_OTP_MAX_ATTEMPTS ? 'attempts_exhausted' : 'not_found';
}

export class PostgresEmailVerificationStore implements EmailVerificationStore {
  constructor(private readonly pool: Pool) {}

  async createChallenge(challenge: NewEmailChallenge): Promise<CreateChallengeResult> {
    return inTransaction(this.pool, async (client) => {
      const limited = await limitSending(client, challenge);
      if (limited) {
        await cleanupTemporaryState(client);
        return limited;
      }
      await client.query(
        `INSERT INTO email_verification_challenges
           (intent_id, email_digest, otp_digest, expires_at, send_count)
         VALUES ($1, $2, $3, clock_timestamp() + ($4 * interval '1 second'), 1)`,
        [challenge.intentId, challenge.emailDigest, challenge.otpDigest, EMAIL_OTP_TTL_SECONDS],
      );
      await cleanupTemporaryState(client);
      return 'created';
    });
  }

  async resendChallenge(challenge: NewEmailChallenge): Promise<ResendChallengeResult> {
    return inTransaction(this.pool, async (client) => {
      const current = await client.query<{
        is_expired: boolean;
        verified_at: Date | null;
        consumed_at: Date | null;
        send_count: number;
        retry_after_seconds: number;
      }>(
        `SELECT expires_at <= clock_timestamp() AS is_expired, verified_at, consumed_at, send_count,
                GREATEST(0, CEIL(EXTRACT(EPOCH FROM (
                  last_sent_at + ($3 * interval '1 second') - clock_timestamp()
                )))::integer) AS retry_after_seconds
         FROM email_verification_challenges
         WHERE intent_id = $1 AND email_digest = $2
         FOR UPDATE`,
        [challenge.intentId, challenge.emailDigest, EMAIL_OTP_RESEND_COOLDOWN_SECONDS],
      );
      const existing = current.rows[0];
      if (!existing) return { status: 'not_found' };
      if (existing.is_expired) return { status: 'expired' };
      if (existing.verified_at || existing.consumed_at) return { status: 'not_found' };
      if (existing.send_count >= EMAIL_OTP_MAX_SENDS) return { status: 'send_limit' };
      if (existing.retry_after_seconds > 0) {
        return { status: 'cooldown', retryAfterSeconds: existing.retry_after_seconds };
      }

      const limited = await limitSending(client, challenge);
      if (limited) {
        await cleanupTemporaryState(client);
        return limited;
      }

      const { rowCount } = await client.query(
        `UPDATE email_verification_challenges SET
           otp_digest = $3,
           attempt_count = 0,
           send_count = send_count + 1,
           last_sent_at = clock_timestamp(),
           expires_at = clock_timestamp() + ($4 * interval '1 second')
         WHERE intent_id = $1 AND email_digest = $2
           AND verified_at IS NULL AND consumed_at IS NULL
           AND expires_at > clock_timestamp()
           AND send_count < $5
           AND last_sent_at <= clock_timestamp() - ($6 * interval '1 second')`,
        [
          challenge.intentId,
          challenge.emailDigest,
          challenge.otpDigest,
          EMAIL_OTP_TTL_SECONDS,
          EMAIL_OTP_MAX_SENDS,
          EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
        ],
      );
      await cleanupTemporaryState(client);
      if (rowCount === 1) return { status: 'sent' };
      return { status: (await isExpired(client, challenge)) ? 'expired' : 'not_found' };
    });
  }

  async verifyChallenge(input: VerifyChallengeInput): Promise<VerifyChallengeResult> {
    return inTransaction(this.pool, async (client) => {
      const limited = await limitVerifying(client, input);
      if (limited) {
        await cleanupTemporaryState(client);
        return limited;
      }

      const candidate = await client.query<{ otp_digest: Buffer; attempt_count: number }>(
        `UPDATE email_verification_challenges SET attempt_count = attempt_count + 1
         WHERE intent_id = $1 AND email_digest = $2
           AND verified_at IS NULL AND consumed_at IS NULL
           AND expires_at > clock_timestamp() AND attempt_count < $3
         RETURNING otp_digest, attempt_count`,
        [input.intentId, input.emailDigest, EMAIL_OTP_MAX_ATTEMPTS],
      );
      const row = candidate.rows[0];
      if (!row) {
        const status = await explainUnusable(client, input);
        await cleanupTemporaryState(client);
        return { status };
      }

      if (!digestMatches(row.otp_digest, input.otpDigest)) {
        await cleanupTemporaryState(client);
        return row.attempt_count >= EMAIL_OTP_MAX_ATTEMPTS
          ? { status: 'attempts_exhausted' }
          : { status: 'invalid', attemptsRemaining: EMAIL_OTP_MAX_ATTEMPTS - row.attempt_count };
      }

      const verified = await client.query<{ expires_in_seconds: number }>(
        `UPDATE email_verification_challenges SET
           verified_at = clock_timestamp(), verification_token_digest = $3
         WHERE intent_id = $1 AND email_digest = $2
           AND verified_at IS NULL AND consumed_at IS NULL
           AND expires_at > clock_timestamp()
         RETURNING GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - clock_timestamp())))::integer) AS expires_in_seconds`,
        [input.intentId, input.emailDigest, input.verificationTokenDigest],
      );
      await cleanupTemporaryState(client);
      if (verified.rowCount === 1) {
        return { status: 'verified', expiresInSeconds: verified.rows[0].expires_in_seconds };
      }
      return { status: (await isExpired(client, input)) ? 'expired' : 'already_verified' };
    });
  }

  async deleteUndeliveredChallenge(intentId: string, otpDigest: Buffer): Promise<void> {
    await this.pool.query(
      `DELETE FROM email_verification_challenges
       WHERE intent_id = $1 AND otp_digest = $2 AND verified_at IS NULL AND consumed_at IS NULL`,
      [intentId, otpDigest],
    );
  }

  async consumeVerification(
    intentId: string,
    emailDigest: Buffer,
    tokenDigest: Buffer,
    client?: PoolClient,
  ): Promise<boolean> {
    const queryable = client ?? this.pool;
    const result = await queryable.query(
      `UPDATE email_verification_challenges SET consumed_at = clock_timestamp()
       WHERE intent_id = $1 AND email_digest = $2 AND verification_token_digest = $3
         AND verified_at IS NOT NULL AND consumed_at IS NULL
         AND expires_at > clock_timestamp()
       RETURNING intent_id`,
      [intentId, emailDigest, tokenDigest],
    );
    return result.rowCount === 1;
  }

  async cleanupExpired(): Promise<void> {
    await inTransaction(this.pool, cleanupTemporaryState);
  }
}
