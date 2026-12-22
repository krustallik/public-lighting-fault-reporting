import crypto from 'node:crypto';
import path from 'node:path';
import { pool } from '../db/pool.js';
import { COORDINATE_TOLERANCE_DEGREES } from '../domain/inventoryIdentity.js';
import { AppError } from '../utils/AppError.js';
import { parseCsvRecords } from './csvRecords.js';
import { MAX_IMPORT_FILE_BYTES, MAX_IMPORT_ROWS, readImportSource } from './importSource/readImportSource.js';

export { parseCsvRecords };

export interface ImportPayload {
  inventory_number: string;
  latitude: number;
  longitude: number;
}

export interface ParsedImportRow {
  rowIndex: number;
  inventoryNumber: string;
  payload: ImportPayload | null;
  errorCode?: string;
  message?: string;
  duplicateOf?: number;
  /** Left out on purpose (a placeholder row), not a failure. */
  skip?: boolean;
  /** Importable, but worth a look. */
  warning?: string;
}

export interface ImportRowResult {
  rowIndex: number;
  inventoryNumber: string;
  action: 'create' | 'update' | 'unchanged' | 'skip' | 'error';
  message?: string;
  existingId?: number;
  code?: string;
}

export interface ImportPreview {
  previewId: string;
  filename: string;
  totalRows: number;
  results: ImportRowResult[];
  pagination: { page: number; limit: number; totalPages: number };
  summary: { toCreate: number; toUpdate: number; unchanged: number; skipped: number; errors: number };
}

export type ImportPreviewSortBy = 'rowIndex' | 'inventoryNumber' | 'action' | 'message';
export type ImportPreviewSortOrder = 'asc' | 'desc';

const IMPORT_PREVIEW_SORT_COLUMNS: Record<ImportPreviewSortBy, string> = {
  rowIndex: 'source_row_number',
  inventoryNumber: `NULLIF(inventory_number, '') COLLATE "C"`,
  action: `CASE preview_action WHEN 'create' THEN 1 WHEN 'update' THEN 2 WHEN 'unchanged' THEN 3 WHEN 'skip' THEN 4 ELSE 5 END`,
  message: `NULLIF(safe_reason, '') COLLATE "C"`,
};

const ALLOWED_FIELDS = ['inventory_number', 'latitude', 'longitude'] as const;
export { MAX_IMPORT_FILE_BYTES, MAX_IMPORT_ROWS };

interface Position { latitude: number; longitude: number }

const samePosition = (a: Position, b: Position) =>
  Math.abs(a.latitude - b.latitude) <= COORDINATE_TOLERANCE_DEGREES
  && Math.abs(a.longitude - b.longitude) <= COORDINATE_TOLERANCE_DEGREES;

/** Short distances only, so a flat projection is exact enough. */
function describeDistance(a: Position, b: Position): string {
  const metres = Math.hypot(
    (a.latitude - b.latitude) * 111_320,
    (a.longitude - b.longitude) * 111_320 * Math.cos((a.latitude * Math.PI) / 180)
  );
  if (metres < 1) return 'menej ako 1 m';
  return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1).replace('.', ',')} km`;
}

async function cleanupExpiredPreviews(): Promise<void> {
  await pool.query("DELETE FROM import_batches WHERE status = 'preview' AND preview_expires_at <= NOW()");
}

function safeFilename(filename: string): string {
  return path.basename(filename.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 255) || 'import';
}

/** The rows of an uploaded file; see `readImportSource` for what was detected in it. */
export function parseImportSource(buffer: Buffer, mimetype: string, originalname: string): ParsedImportRow[] {
  return readImportSource(buffer, originalname, undefined, mimetype).rows;
}

/** Backward-named export retained for focused parser callers; now returns all source rows with errors. */
export const parseImportBuffer = parseImportSource;

export async function buildImportPreview(
  adminId: number,
  filename: string,
  parsedRows: ParsedImportRow[],
  uploaderUsername: string | null = null,
  page = 1,
  limit = 25,
  sortBy: ImportPreviewSortBy = 'rowIndex',
  sortOrder: ImportPreviewSortOrder = 'asc'
): Promise<ImportPreview> {
  await cleanupExpiredPreviews();
  // Only usable rows take part: a broken twin reports its own problem and does not block the good one.
  const duplicateGroups = new Map<string, ParsedImportRow[]>();
  const duplicateSkips = new Set<number>();
  for (const row of parsedRows) {
    if (!row.payload) continue;
    const group = duplicateGroups.get(row.inventoryNumber);
    if (group) group.push(row);
    else duplicateGroups.set(row.inventoryNumber, [row]);
  }
  for (const [first, ...duplicates] of duplicateGroups.values()) {
    if (!duplicates.length) continue;
    if (duplicates.every((row) => samePosition(row.payload!, first.payload!))) {
      for (const duplicate of duplicates) {
        duplicateSkips.add(duplicate.rowIndex);
        duplicate.duplicateOf = first.rowIndex;
      }
      continue;
    }
    const lines = [first, ...duplicates].map((row) => row.rowIndex);
    const listed = `${lines.slice(0, 5).join(', ')}${lines.length > 5 ? ', …' : ''}`;
    for (const row of [first, ...duplicates]) {
      row.errorCode = 'conflicting_duplicate_inventory_number';
      row.message = `Číslo stožiara sa v súbore opakuje s rozdielnymi súradnicami (riadky ${listed})`;
      row.payload = null;
    }
  }

  const identities = [...new Set(parsedRows.filter((row) => row.payload && !duplicateSkips.has(row.rowIndex)).map((row) => row.payload!.inventory_number))];
  const existing = new Map<string, { id: number; latitude: number; longitude: number }>();
  for (let offset = 0; offset < identities.length; offset += 500) {
    const chunk = identities.slice(offset, offset + 500);
    const { rows } = await pool.query<{ inventory_number: string; id: number; latitude: number; longitude: number }>(
      `SELECT inventory_number, id, ST_Y(geom)::float8 AS latitude, ST_X(geom)::float8 AS longitude
         FROM light_points WHERE inventory_number = ANY($1::text[])`, [chunk]
    );
    for (const row of rows) existing.set(row.inventory_number, { id: row.id, latitude: row.latitude, longitude: row.longitude });
  }
  const summary = { toCreate: 0, toUpdate: 0, unchanged: 0, skipped: 0, errors: 0 };
  const previewId = crypto.randomUUID();
  const safePage = Math.max(1, Math.trunc(page));
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: batchRows } = await client.query<{ id: number }>(
      `INSERT INTO import_batches
         (filename, uploaded_by_admin_id, uploaded_by_username_snapshot, total_rows, status, update_existing,
          confirmation_key, preview_expires_at, skipped_rows, failed_rows)
       VALUES ($1, $2, $3, $4, 'preview', FALSE, $5, NOW() + INTERVAL '15 minutes', $6, $7)
       RETURNING id`,
      [safeFilename(filename), adminId, uploaderUsername, parsedRows.length, previewId, summary.skipped, summary.errors]
    );
    const batchId = batchRows[0].id;
    const insertChunkSize = 500;
    for (let offset = 0; offset < parsedRows.length; offset += insertChunkSize) {
      const rows = parsedRows.slice(offset, offset + insertChunkSize);
      const sourceRows: number[] = [];
      const inventoryNumbers: Array<string | null> = [];
      const outcomes: string[] = [];
      const actions: string[] = [];
      const existingIds: Array<number | null> = [];
      const reasonCodes: Array<string | null> = [];
      const safeReasons: Array<string | null> = [];
      const payloads: Array<string | null> = [];
      for (const row of rows) {
        const existingLamp = row.payload ? existing.get(row.payload.inventory_number) : undefined;
        let action: ImportRowResult['action'];
        let code: string | null = null;
        let reason: string | null = null;
        let existingIdValue: number | null = null;
        if (duplicateSkips.has(row.rowIndex) || row.skip) {
          action = 'skip';
          code = row.skip ? row.errorCode ?? 'skipped' : 'duplicate_in_same_import';
          reason = row.skip ? row.message ?? null : `Duplicita riadku ${row.duplicateOf}`;
          summary.skipped += 1;
        } else if (row.errorCode || !row.payload) {
          action = 'error'; code = row.errorCode ?? 'invalid_row'; reason = row.message ?? 'Neplatný riadok';
          summary.errors += 1;
        } else if (existingLamp && samePosition(existingLamp, row.payload)) {
          action = 'unchanged'; existingIdValue = existingLamp.id;
          reason = 'Svetelný bod už existuje s rovnakými súradnicami';
          summary.unchanged += 1;
        } else if (existingLamp) {
          action = 'update'; existingIdValue = existingLamp.id;
          reason = `Poloha sa líši o ${describeDistance(existingLamp, row.payload)}; prepíše sa iba pri zapnutej aktualizácii`;
          summary.toUpdate += 1;
        } else {
          action = 'create';
          summary.toCreate += 1;
        }
        if (row.warning && action !== 'skip' && action !== 'error') {
          reason = action === 'create' ? row.warning : `${reason}. ${row.warning}`;
        }
        sourceRows.push(row.rowIndex);
        inventoryNumbers.push(row.inventoryNumber || null);
        actions.push(action);
        existingIds.push(existingIdValue);
        reasonCodes.push(code);
        safeReasons.push(reason);
        outcomes.push(action === 'error' ? 'failed' : action === 'skip' ? 'skipped' : 'pending');
        payloads.push(action === 'error' || action === 'skip' ? null : JSON.stringify(row.payload));
      }
      await client.query(
        `INSERT INTO import_batch_rows
           (batch_id, source_row_number, inventory_number, outcome, preview_action, preview_existing_id,
            reason_code, safe_reason, payload)
         SELECT $1, input.source_row_number, input.inventory_number, input.outcome, input.preview_action,
                input.preview_existing_id, input.reason_code, input.safe_reason, input.payload
           FROM UNNEST($2::integer[], $3::text[], $4::varchar[], $5::varchar[], $6::integer[],
                       $7::varchar[], $8::text[], $9::jsonb[]) AS input
                (source_row_number, inventory_number, outcome, preview_action, preview_existing_id,
                 reason_code, safe_reason, payload)`,
        [batchId, sourceRows, inventoryNumbers, outcomes, actions, existingIds, reasonCodes, safeReasons, payloads]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve the original error */ }
    throw error;
  } finally { client.release(); }
  return getImportPreviewPage(adminId, previewId, safePage, safeLimit, sortBy, sortOrder);
}

export async function getImportPreviewPage(
  adminId: number,
  previewId: string,
  page = 1,
  limit = 25,
  sortBy: ImportPreviewSortBy = 'rowIndex',
  sortOrder: ImportPreviewSortOrder = 'asc'
): Promise<ImportPreview> {
  await cleanupExpiredPreviews();
  const safePage = Math.max(1, Math.trunc(page));
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const start = (safePage - 1) * safeLimit;
  const sortColumn = IMPORT_PREVIEW_SORT_COLUMNS[sortBy] ?? IMPORT_PREVIEW_SORT_COLUMNS.rowIndex;
  const direction = sortOrder === 'desc' ? 'DESC' : 'ASC';
  const { rows: batches } = await pool.query<{ filename: string; total_rows: number }>(
    `SELECT filename, total_rows FROM import_batches
      WHERE confirmation_key = $1 AND uploaded_by_admin_id = $2 AND status = 'preview'`, [previewId, adminId]
  );
  const batch = batches[0];
  if (!batch) throw new AppError(404, 'Náhľad importu vypršal alebo sa nenašiel');
  const { rows } = await pool.query<{
    source_row_number: number; inventory_number: string | null; preview_action: ImportRowResult['action'];
    preview_existing_id: number | null; reason_code: string | null; safe_reason: string | null;
  }>(
    `SELECT source_row_number, inventory_number, preview_action, preview_existing_id, reason_code, safe_reason
       FROM import_batch_rows WHERE batch_id = (SELECT id FROM import_batches WHERE confirmation_key = $1)
      ORDER BY ${sortColumn} ${direction} NULLS LAST, source_row_number ASC LIMIT $2 OFFSET $3`, [previewId, safeLimit, start]
  );
  const { rows: counts } = await pool.query<{
    to_create: string; to_update: string; unchanged: string; skipped: string; errors: string;
  }>(
    `SELECT COUNT(*) FILTER (WHERE preview_action = 'create')::text AS to_create,
            COUNT(*) FILTER (WHERE preview_action = 'update')::text AS to_update,
            COUNT(*) FILTER (WHERE preview_action = 'unchanged')::text AS unchanged,
            COUNT(*) FILTER (WHERE outcome = 'skipped')::text AS skipped,
            COUNT(*) FILTER (WHERE outcome = 'failed')::text AS errors
       FROM import_batch_rows WHERE batch_id = (SELECT id FROM import_batches WHERE confirmation_key = $1)`, [previewId]
  );
  const resultCounts = counts[0];
  return {
    previewId, filename: batch.filename, totalRows: batch.total_rows,
    results: rows.map((row) => ({
      rowIndex: row.source_row_number, inventoryNumber: row.inventory_number ?? '', action: row.preview_action,
      ...(row.preview_existing_id === null ? {} : { existingId: row.preview_existing_id }),
      ...(row.reason_code ? { code: row.reason_code } : {}),
      ...(row.safe_reason ? { message: row.safe_reason } : {}),
    })),
    summary: {
      toCreate: Number(resultCounts.to_create), toUpdate: Number(resultCounts.to_update),
      unchanged: Number(resultCounts.unchanged), skipped: Number(resultCounts.skipped), errors: Number(resultCounts.errors),
    },
    pagination: { page: safePage, limit: safeLimit, totalPages: Math.ceil(batch.total_rows / safeLimit) || 1 },
  };
}

export async function confirmImport(
  adminId: number,
  previewId: string,
  allowUpdate: boolean
): Promise<{ batchId: number; status: string; totalRows: number }> {
  await cleanupExpiredPreviews();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{
      id: number; status: string; total_rows: number; preview_expires_at: Date | null;
    }>(
      `SELECT id, status, total_rows, preview_expires_at FROM import_batches
        WHERE confirmation_key = $1 AND uploaded_by_admin_id = $2 FOR UPDATE`, [previewId, adminId]
    );
    const batch = rows[0];
    if (!batch) throw new AppError(400, 'Náhľad importu vypršal alebo sa nenašiel');
    if (batch.status === 'preview') {
      if (!batch.preview_expires_at || batch.preview_expires_at.getTime() <= Date.now()) {
        throw new AppError(400, 'Náhľad importu vypršal alebo sa nenašiel');
      }
      await client.query(
        `UPDATE import_batches SET status = 'queued', update_existing = $2, queued_at = NOW(), preview_expires_at = NULL,
           successful_rows = 0, applied_rows = 0, created_rows = 0, updated_rows = 0, unchanged_rows = 0,
           skipped_rows = (SELECT COUNT(*) FROM import_batch_rows WHERE batch_id = $1 AND outcome = 'skipped'),
           failed_rows = (SELECT COUNT(*) FROM import_batch_rows WHERE batch_id = $1 AND outcome = 'failed')
         WHERE id = $1`, [batch.id, allowUpdate]
      );
      batch.status = 'queued';
    }
    await client.query('COMMIT');
    return { batchId: batch.id, status: batch.status, totalRows: batch.total_rows };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve the original error */ }
    throw error;
  } finally { client.release(); }
}

export async function listImportBatches(limit = 50, offset = 0) {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const safeOffset = Math.max(0, Math.trunc(offset));
  const { rows } = await pool.query(
    `SELECT b.id, b.filename, b.uploaded_by_admin_id,
            COALESCE(b.uploaded_by_username_snapshot, a.username) AS uploaded_by_username,
            b.total_rows, b.created_rows, b.updated_rows, b.skipped_rows, b.failed_rows,
            b.successful_rows, b.applied_rows, b.unchanged_rows, b.status,
            b.created_at, b.queued_at, b.started_at, b.completed_at
       FROM import_batches b LEFT JOIN admins a ON a.id = b.uploaded_by_admin_id
      ORDER BY b.created_at DESC, b.id DESC LIMIT $1 OFFSET $2`, [safeLimit, safeOffset]
  );
  return rows;
}

export async function getImportBatch(batchId: number) {
  const { rows } = await pool.query(
    `SELECT b.id, b.filename, b.uploaded_by_admin_id,
            COALESCE(b.uploaded_by_username_snapshot, a.username) AS uploaded_by_username,
            b.total_rows, b.created_rows, b.updated_rows, b.skipped_rows, b.failed_rows,
            b.successful_rows, b.applied_rows, b.unchanged_rows, b.status,
            b.created_at, b.queued_at, b.started_at, b.completed_at
       FROM import_batches b LEFT JOIN admins a ON a.id = b.uploaded_by_admin_id
      WHERE b.id = $1`, [batchId]
  );
  return rows[0] ?? null;
}

export async function listImportBatchRows(batchId: number, outcome: string | undefined, limit: number, cursor: number) {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const conditions = ['batch_id = $1', 'source_row_number > $2'];
  const params: unknown[] = [batchId, Math.max(0, Math.trunc(cursor))];
  if (outcome && ['pending', 'created', 'updated', 'unchanged', 'skipped', 'failed'].includes(outcome)) {
    params.push(outcome); conditions.push(`outcome = $${params.length}`);
  } else if (outcome) throw new AppError(400, 'Neplatný filter výsledku importu');
  params.push(safeLimit);
  const { rows } = await pool.query(
    `SELECT source_row_number, inventory_number, outcome, entity_id, reason_code, safe_reason, created_at, updated_at
       FROM import_batch_rows WHERE ${conditions.join(' AND ')}
      ORDER BY source_row_number LIMIT $${params.length}`, params
  );
  return { items: rows, nextCursor: rows.length === safeLimit ? Number(rows[rows.length - 1].source_row_number) : null };
}

export const importFieldAllowlist = ALLOWED_FIELDS;
