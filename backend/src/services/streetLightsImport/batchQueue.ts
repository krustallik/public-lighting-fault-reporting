import { randomUUID } from 'node:crypto';
import { pool } from '../../db/pool.js';
import { inTransaction } from '../../db/transaction.js';
import { APPLY_ROWS_SQL } from './applyRowsSql.js';

const LEASE_SECONDS = 30;

/** A batch this worker holds; the token stops a worker that lost its lease from writing. */
export interface ClaimedBatch {
  id: number;
  worker_token: string;
}

/** Takes the oldest waiting batch, unless one is being processed. A batch with a lapsed lease waits again. */
export async function claimBatch(): Promise<ClaimedBatch | null> {
  return inTransaction(pool, async (client) => {
    await client.query("DELETE FROM import_batches WHERE status = 'preview' AND preview_expires_at <= NOW()");
    await client.query(`UPDATE import_batches SET status = 'queued', worker_token = NULL, lease_until = NULL
      WHERE status = 'processing' AND lease_until < NOW()`);
    const { rows } = await client.query<{ id: number }>(
      `SELECT id FROM import_batches queued
        WHERE queued.status = 'queued'
          AND NOT EXISTS (SELECT 1 FROM import_batches processing_batch WHERE processing_batch.status = 'processing')
        ORDER BY queued.queued_at, queued.id LIMIT 1 FOR UPDATE OF queued SKIP LOCKED`,
    );
    const candidate = rows[0];
    if (!candidate) return null;
    const { rows: claimed } = await client.query<ClaimedBatch>(
      `UPDATE import_batches SET status = 'processing', worker_token = $2,
         lease_until = NOW() + ($3 * INTERVAL '1 second'), started_at = COALESCE(started_at, NOW()), attempt_count = attempt_count + 1
       WHERE id = $1 RETURNING id, worker_token`,
      [candidate.id, randomUUID(), LEASE_SECONDS],
    );
    return claimed[0] ?? null;
  });
}

/** Applies the next rows and returns how many there were; 0 means that none is waiting. */
export async function applyRows(batch: ClaimedBatch, limit: number): Promise<number> {
  const { rows } = await pool.query(APPLY_ROWS_SQL, [batch.id, batch.worker_token, LEASE_SECONDS, limit]);
  return rows.length;
}

export async function failNextPendingRow(
  batch: ClaimedBatch,
  failure: { code: string; reason: string },
): Promise<void> {
  await pool.query(
    `WITH batch AS MATERIALIZED (
       SELECT id FROM import_batches WHERE id = $1 AND status = 'processing' AND worker_token = $2 FOR UPDATE
     ), candidate AS MATERIALIZED (
       SELECT r.id, r.batch_id FROM import_batch_rows r JOIN batch b ON b.id = r.batch_id
        WHERE r.outcome = 'pending' ORDER BY r.source_row_number LIMIT 1 FOR UPDATE OF r
     ), failed AS (
       UPDATE import_batch_rows r SET outcome = 'failed', reason_code = $3, safe_reason = $4, payload = NULL, updated_at = NOW()
        FROM candidate c WHERE r.id = c.id AND r.batch_id = c.batch_id AND r.outcome = 'pending'
       RETURNING r.batch_id
     ), counts AS (SELECT batch_id, COUNT(*)::integer AS failed FROM failed GROUP BY batch_id)
     UPDATE import_batches b SET failed_rows = b.failed_rows + c.failed,
       lease_until = NOW() + ($5 * INTERVAL '1 second')
       FROM counts c WHERE b.id = c.batch_id AND b.worker_token = $2`,
    [batch.id, batch.worker_token, failure.code, failure.reason, LEASE_SECONDS],
  );
}

export async function completeBatch(batch: ClaimedBatch): Promise<void> {
  await pool.query(
    `UPDATE import_batches b
        SET status = CASE WHEN b.failed_rows > 0 THEN 'completed_with_errors' ELSE 'completed' END,
            completed_at = NOW(), lease_until = NULL, worker_token = NULL
      WHERE b.id = $1 AND b.status = 'processing' AND b.worker_token = $2
        AND NOT EXISTS (SELECT 1 FROM import_batch_rows r WHERE r.batch_id = b.id AND r.outcome = 'pending')`,
    [batch.id, batch.worker_token],
  );
}
