import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';
import { isUuid } from '../../utils/requestNumbers.js';
import type { ImportAction, ImportPreview, ImportPreviewSortBy, ImportPreviewSortOrder } from './types.js';

const SORT_COLUMNS: Record<ImportPreviewSortBy, string> = {
  rowIndex: 'source_row_number',
  inventoryNumber: `NULLIF(inventory_number, '') COLLATE "C"`,
  action: `CASE preview_action WHEN 'create' THEN 1 WHEN 'update' THEN 2 WHEN 'unchanged' THEN 3 WHEN 'skip' THEN 4 ELSE 5 END`,
  message: `NULLIF(safe_reason, '') COLLATE "C"`,
};

export async function deleteExpiredPreviews(): Promise<void> {
  await pool.query("DELETE FROM import_batches WHERE status = 'preview' AND preview_expires_at <= NOW()");
}

export async function getImportPreviewPage(
  adminId: number,
  previewId: string,
  page = 1,
  limit = 25,
  sortBy: ImportPreviewSortBy = 'rowIndex',
  sortOrder: ImportPreviewSortOrder = 'asc',
): Promise<ImportPreview> {
  if (!isUuid(previewId)) throw new AppError(404, 'Náhľad importu vypršal alebo sa nenašiel');
  await deleteExpiredPreviews();
  const safePage = Math.max(1, Math.trunc(page));
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const sortColumn = SORT_COLUMNS[sortBy] ?? SORT_COLUMNS.rowIndex;
  const direction = sortOrder === 'desc' ? 'DESC' : 'ASC';
  const { rows: batches } = await pool.query<{ filename: string; total_rows: number }>(
    `SELECT filename, total_rows FROM import_batches
      WHERE confirmation_key = $1 AND uploaded_by_admin_id = $2 AND status = 'preview'`,
    [previewId, adminId],
  );
  const batch = batches[0];
  if (!batch) throw new AppError(404, 'Náhľad importu vypršal alebo sa nenašiel');
  const { rows } = await pool.query<{
    source_row_number: number;
    inventory_number: string | null;
    preview_action: ImportAction;
    preview_existing_id: number | null;
    reason_code: string | null;
    safe_reason: string | null;
  }>(
    `SELECT source_row_number, inventory_number, preview_action, preview_existing_id, reason_code, safe_reason
       FROM import_batch_rows WHERE batch_id = (SELECT id FROM import_batches WHERE confirmation_key = $1)
      ORDER BY ${sortColumn} ${direction} NULLS LAST, source_row_number ASC LIMIT $2 OFFSET $3`,
    [previewId, safeLimit, (safePage - 1) * safeLimit],
  );
  const { rows: counts } = await pool.query<{
    to_create: string;
    to_update: string;
    unchanged: string;
    skipped: string;
    errors: string;
  }>(
    `SELECT COUNT(*) FILTER (WHERE preview_action = 'create')::text AS to_create,
            COUNT(*) FILTER (WHERE preview_action = 'update')::text AS to_update,
            COUNT(*) FILTER (WHERE preview_action = 'unchanged')::text AS unchanged,
            COUNT(*) FILTER (WHERE outcome = 'skipped')::text AS skipped,
            COUNT(*) FILTER (WHERE outcome = 'failed')::text AS errors
       FROM import_batch_rows WHERE batch_id = (SELECT id FROM import_batches WHERE confirmation_key = $1)`,
    [previewId],
  );
  const resultCounts = counts[0];
  return {
    previewId,
    filename: batch.filename,
    totalRows: batch.total_rows,
    results: rows.map((row) => ({
      rowIndex: row.source_row_number,
      inventoryNumber: row.inventory_number ?? '',
      action: row.preview_action,
      ...(row.preview_existing_id === null ? {} : { existingId: row.preview_existing_id }),
      ...(row.reason_code ? { code: row.reason_code } : {}),
      ...(row.safe_reason ? { message: row.safe_reason } : {}),
    })),
    summary: {
      toCreate: Number(resultCounts.to_create),
      toUpdate: Number(resultCounts.to_update),
      unchanged: Number(resultCounts.unchanged),
      skipped: Number(resultCounts.skipped),
      errors: Number(resultCounts.errors),
    },
    pagination: { page: safePage, limit: safeLimit, totalPages: Math.ceil(batch.total_rows / safeLimit) || 1 },
  };
}
