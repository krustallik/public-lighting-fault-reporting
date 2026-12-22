import type { PoolClient } from 'pg';
import type { VerificationRateKeys } from './types.js';

interface RateLimit {
  scope: 'send_email' | 'send_ip' | 'verify_email' | 'verify_ip';
  keyDigest: Buffer;
  /** Per hour. */
  maxAttempts: number;
}

export interface RateLimited {
  status: 'rate_limited';
  retryAfterSeconds: number;
}

/** Counts the attempt against every limit; the longest wait wins when more of them are used up. */
async function applyRateLimits(client: PoolClient, limits: RateLimit[]): Promise<RateLimited | undefined> {
  let retryAfterSeconds = 0;
  for (const limit of limits) {
    const result = await client.query<{ attempt_count: number; retry_after_seconds: number }>(
      `INSERT INTO email_verification_rate_limits
         (scope, key_digest, window_started_at, attempt_count, updated_at)
       VALUES ($1, $2, statement_timestamp(), 1, statement_timestamp())
       ON CONFLICT (scope, key_digest) DO UPDATE SET
         attempt_count = CASE
           WHEN email_verification_rate_limits.window_started_at <= statement_timestamp() - interval '1 hour'
             THEN 1
           ELSE LEAST(email_verification_rate_limits.attempt_count + 1, 2147483647)
         END,
         window_started_at = CASE
           WHEN email_verification_rate_limits.window_started_at <= statement_timestamp() - interval '1 hour'
             THEN statement_timestamp()
           ELSE email_verification_rate_limits.window_started_at
         END,
         updated_at = statement_timestamp()
       RETURNING attempt_count,
         GREATEST(1, CEIL(EXTRACT(EPOCH FROM (
           window_started_at + interval '1 hour' - statement_timestamp()
         )))::integer) AS retry_after_seconds`,
      [limit.scope, limit.keyDigest],
    );
    const row = result.rows[0];
    if (!row || row.attempt_count > limit.maxAttempts) {
      retryAfterSeconds = Math.max(retryAfterSeconds, row?.retry_after_seconds ?? 3600);
    }
  }
  return retryAfterSeconds > 0 ? { status: 'rate_limited', retryAfterSeconds } : undefined;
}

export function limitSending(
  client: PoolClient,
  { emailDigest, ipDigest }: VerificationRateKeys,
): Promise<RateLimited | undefined> {
  return applyRateLimits(client, [
    { scope: 'send_email', keyDigest: emailDigest, maxAttempts: 3 },
    { scope: 'send_ip', keyDigest: ipDigest, maxAttempts: 15 },
  ]);
}

export function limitVerifying(
  client: PoolClient,
  { emailDigest, ipDigest }: VerificationRateKeys,
): Promise<RateLimited | undefined> {
  return applyRateLimits(client, [
    { scope: 'verify_email', keyDigest: emailDigest, maxAttempts: 15 },
    { scope: 'verify_ip', keyDigest: ipDigest, maxAttempts: 30 },
  ]);
}
