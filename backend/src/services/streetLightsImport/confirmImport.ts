import { pool } from '../../db/pool.js';
import { inTransaction } from '../../db/transaction.js';
import { AppError } from '../../utils/AppError.js';
import { isUuid } from '../../utils/requestNumbers.js';
import { deleteExpiredPreviews } from './previewPage.js';

const EXPIRED = 'Náhľad importu vypršal alebo sa nenašiel';

/** Hands the preview over to the queue worker. Confirming the same preview again only reports its state. */
export async function confirmImport(
  adminId: number,
  previewId: string,
  allowUpdate: boolean,
): Promise<{ batchId: number; status: string; totalRows: number }> {
  if (!isUuid(previewId)) throw new AppError(400, EXPIRED);
  await deleteExpiredPreviews();
  return inTransaction(pool, async (client) => {
    const {
      rows: [batch],
    } = await client.query<{
      id: number;
      filename: string | null;
      status: string;
      total_rows: number;
      preview_expires_at: Date | null;
    }>(
      `SELECT id, filename, status, total_rows, preview_expires_at FROM import_batches
        WHERE confirmation_key = $1 AND uploaded_by_admin_id = $2 FOR UPDATE`,
      [previewId, adminId],
    );
    if (!batch) throw new AppError(400, EXPIRED);
    if (batch.status !== 'preview') return { batchId: batch.id, status: batch.status, totalRows: batch.total_rows };
    if (!batch.preview_expires_at || batch.preview_expires_at.getTime() <= Date.now()) throw new AppError(400, EXPIRED);
    await client.query(
      `UPDATE import_batches SET status = 'queued', update_existing = $2, queued_at = NOW(), preview_expires_at = NULL,
         successful_rows = 0, applied_rows = 0, created_rows = 0, updated_rows = 0, unchanged_rows = 0,
         skipped_rows = (SELECT COUNT(*) FROM import_batch_rows WHERE batch_id = $1 AND outcome = 'skipped'),
         failed_rows = (SELECT COUNT(*) FROM import_batch_rows WHERE batch_id = $1 AND outcome = 'failed')
       WHERE id = $1`,
      [batch.id, allowUpdate],
    );
    await client.query(
      `INSERT INTO admin_activity_logs (admin_id, actor_username_snapshot, action, entity_type, entity_id, details)
       VALUES ($1, (SELECT username FROM admins WHERE id = $1), 'import_confirmed', 'import_batch', $2, $3::jsonb)`,
      [adminId, batch.id, JSON.stringify({ filename: batch.filename, totalRows: batch.total_rows, allowUpdate })],
    );
    return { batchId: batch.id, status: 'queued', totalRows: batch.total_rows };
  });
}
