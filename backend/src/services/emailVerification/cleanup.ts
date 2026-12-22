import type { PoolClient } from 'pg';

const CLEANUP_BATCH_SIZE = 100;
const CLEANUP_MAX_BATCHES_PER_TABLE = 10;
const CLEANUP_TIME_BUDGET_MS = 1000;

/** Deletes old codes and counters. Bounded, because it runs inside the requests of residents. */
export async function cleanupTemporaryState(client: PoolClient): Promise<void> {
  const cleanupTableInBatches = async (statement: string) => {
    const deadline = Date.now() + CLEANUP_TIME_BUDGET_MS;
    for (let batch = 0; batch < CLEANUP_MAX_BATCHES_PER_TABLE && Date.now() < deadline; batch += 1) {
      const result = await client.query(statement, [CLEANUP_BATCH_SIZE]);
      if ((result.rowCount ?? 0) < CLEANUP_BATCH_SIZE) break;
      // Keep the bounded cleanup loop responsive even if a database driver returns at the deadline.
      if (Date.now() >= deadline) break;
    }
  };

  await cleanupTableInBatches(
    `WITH stale AS (
       SELECT ctid FROM email_verification_challenges
       WHERE expires_at < clock_timestamp() - interval '1 hour'
          OR consumed_at < clock_timestamp() - interval '1 hour'
       ORDER BY expires_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     DELETE FROM email_verification_challenges AS challenge
     USING stale WHERE challenge.ctid = stale.ctid`,
  );
  await cleanupTableInBatches(
    `WITH stale AS (
       SELECT ctid FROM email_verification_rate_limits
       WHERE updated_at < clock_timestamp() - interval '48 hours'
       ORDER BY updated_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     DELETE FROM email_verification_rate_limits AS rate_limit
     USING stale WHERE rate_limit.ctid = stale.ctid`,
  );
}
