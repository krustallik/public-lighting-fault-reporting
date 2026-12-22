import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';

const ROW_OUTCOMES = ['pending', 'created', 'updated', 'unchanged', 'skipped', 'failed'];

const SELECT_BATCHES = `
  SELECT b.id, b.filename, b.uploaded_by_admin_id,
         COALESCE(b.uploaded_by_username_snapshot, a.username) AS uploaded_by_username,
         b.total_rows, b.created_rows, b.updated_rows, b.skipped_rows, b.failed_rows,
         b.successful_rows, b.applied_rows, b.unchanged_rows, b.status,
         b.created_at, b.queued_at, b.started_at, b.completed_at
    FROM import_batches b LEFT JOIN admins a ON a.id = b.uploaded_by_admin_id`;

export async function listImportBatches(limit = 50, offset = 0) {
  const { rows } = await pool.query(`${SELECT_BATCHES} ORDER BY b.created_at DESC, b.id DESC LIMIT $1 OFFSET $2`, [
    Math.min(100, Math.max(1, Math.trunc(limit))),
    Math.max(0, Math.trunc(offset)),
  ]);
  return rows;
}

export async function getImportBatch(batchId: number) {
  const { rows } = await pool.query(`${SELECT_BATCHES} WHERE b.id = $1`, [batchId]);
  return rows[0] ?? null;
}

/** Rows after `cursor` (a row number of the file); `page` counts pages from there. */
export async function listImportBatchRows(
  batchId: number,
  outcome: string | undefined,
  limit: number,
  cursor: number,
  page = 1,
) {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const conditions = ['batch_id = $1', 'source_row_number > $2'];
  const params: unknown[] = [batchId, Math.max(0, Math.trunc(cursor))];
  if (outcome) {
    if (!ROW_OUTCOMES.includes(outcome)) throw new AppError(400, 'Neplatný filter výsledku importu');
    conditions.push(`outcome = $${params.push(outcome)}`);
  }
  params.push(safeLimit, (page - 1) * safeLimit);
  const { rows } = await pool.query(
    `SELECT source_row_number, inventory_number, outcome, entity_id, reason_code, safe_reason, created_at, updated_at
       FROM import_batch_rows WHERE ${conditions.join(' AND ')}
      ORDER BY source_row_number LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    items: rows,
    nextCursor: rows.length === safeLimit ? Number(rows[rows.length - 1].source_row_number) : null,
  };
}
