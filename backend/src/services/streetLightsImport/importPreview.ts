import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { pool } from '../../db/pool.js';
import { inTransaction } from '../../db/transaction.js';
import { markDuplicates, planRow, type ExistingLamp } from './planPreview.js';
import { deleteExpiredPreviews, getImportPreviewPage } from './previewPage.js';
import type { ImportPreview, ParsedImportRow } from './types.js';

const ROWS_PER_QUERY = 500;

function safeFilename(filename: string): string {
  return (
    path
      .basename(filename.replace(/\\/g, '/'))
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 255) || 'import'
  );
}

function* chunksOf<Item>(items: readonly Item[]): Generator<Item[]> {
  for (let offset = 0; offset < items.length; offset += ROWS_PER_QUERY)
    yield items.slice(offset, offset + ROWS_PER_QUERY);
}

async function findExistingLamps(rows: readonly ParsedImportRow[]): Promise<Map<string, ExistingLamp>> {
  const numbers = new Set<string>();
  for (const row of rows) if (row.payload && row.duplicateOf === undefined) numbers.add(row.payload.inventory_number);
  const existing = new Map<string, ExistingLamp>();
  for (const chunk of chunksOf([...numbers])) {
    const { rows: lamps } = await pool.query<ExistingLamp & { inventory_number: string }>(
      `SELECT inventory_number, id, ST_Y(geom)::float8 AS latitude, ST_X(geom)::float8 AS longitude
         FROM light_points WHERE inventory_number = ANY($1::text[])`,
      [chunk],
    );
    for (const { inventory_number, ...lamp } of lamps) existing.set(inventory_number, lamp);
  }
  return existing;
}

async function insertPlannedRows(
  client: PoolClient,
  batchId: number,
  rows: readonly ParsedImportRow[],
  existing: Map<string, ExistingLamp>,
): Promise<void> {
  const planned = rows.map((row) => {
    const plan = planRow(row, row.payload ? existing.get(row.payload.inventory_number) : undefined);
    const outcome = plan.action === 'error' ? 'failed' : plan.action === 'skip' ? 'skipped' : 'pending';
    return { row, ...plan, outcome, payload: outcome === 'pending' ? JSON.stringify(row.payload) : null };
  });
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
    [
      batchId,
      planned.map(({ row }) => row.rowIndex),
      planned.map(({ row }) => row.inventoryNumber || null),
      planned.map(({ outcome }) => outcome),
      planned.map(({ action }) => action),
      planned.map(({ existingId }) => existingId),
      planned.map(({ code }) => code),
      planned.map(({ reason }) => reason),
      planned.map(({ payload }) => payload),
    ],
  );
}

/** Stores what the import would do with every row. Nothing changes in the inventory until it is confirmed. */
export async function buildImportPreview(
  adminId: number,
  filename: string,
  parsedRows: ParsedImportRow[],
  uploaderUsername: string | null = null,
  page = 1,
  limit = 25,
): Promise<ImportPreview> {
  await deleteExpiredPreviews();
  const rows = markDuplicates(parsedRows);
  const existing = await findExistingLamps(rows);
  const previewId = randomUUID();
  await inTransaction(pool, async (client) => {
    const {
      rows: [batch],
    } = await client.query<{ id: number }>(
      `INSERT INTO import_batches
         (filename, uploaded_by_admin_id, uploaded_by_username_snapshot, total_rows, status, update_existing,
          confirmation_key, preview_expires_at)
       VALUES ($1, $2, $3, $4, 'preview', FALSE, $5, NOW() + INTERVAL '15 minutes')
       RETURNING id`,
      [safeFilename(filename), adminId, uploaderUsername, rows.length, previewId],
    );
    for (const chunk of chunksOf(rows)) await insertPlannedRows(client, batch.id, chunk, existing);
  });
  return getImportPreviewPage(adminId, previewId, page, limit);
}
