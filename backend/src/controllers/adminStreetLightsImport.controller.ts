import { readImportSource, type ColumnMapping } from '../services/importSource/readImportSource.js';
import { confirmImport } from '../services/streetLightsImport/confirmImport.js';
import { getImportBatch, listImportBatchRows } from '../services/streetLightsImport/importBatches.js';
import { buildImportPreview } from '../services/streetLightsImport/importPreview.js';
import { getImportPreviewPage } from '../services/streetLightsImport/previewPage.js';
import type { ImportPreviewSortBy, ImportPreviewSortOrder } from '../services/streetLightsImport/types.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { MAX_RECORD_ID, parseRecordId } from '../utils/requestNumbers.js';

/** `?columns=number,latitude,longitude` (zero-based) when the admin picked the columns by hand. */
function parseColumnChoice(value: unknown): ColumnMapping | undefined {
  if (value === undefined) return undefined;
  const parts = String(value).split(',').map(Number);
  if (parts.length !== 3 || !parts.every(Number.isSafeInteger)) throw new AppError(400, 'Neplatný výber stĺpcov');
  return { number: parts[0], latitude: parts[1], longitude: parts[2] };
}

export const importPreview = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError(400, 'Vyberte súbor na import');
  }
  const { rows, detected } = readImportSource(
    req.file.buffer,
    req.file.originalname,
    parseColumnChoice(req.query.columns),
    req.file.mimetype,
  );
  const preview = await buildImportPreview(
    req.admin!.id,
    req.file.originalname,
    rows,
    req.admin!.username,
    Number(req.query.page) || 1,
    Number(req.query.limit) || 25,
  );
  res.json({ success: true, data: { ...preview, detected } });
});

export const getImportPreviewRows = asyncHandler(async (req, res) => {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(limit))
    throw new AppError(400, 'Neplatné stránkovanie náhľadu');
  const sortByValue = req.query.sortBy === undefined ? 'rowIndex' : String(req.query.sortBy);
  const sortOrderValue = req.query.sortOrder === undefined ? 'asc' : String(req.query.sortOrder);
  if (
    !['rowIndex', 'inventoryNumber', 'action', 'message'].includes(sortByValue) ||
    !['asc', 'desc'].includes(sortOrderValue)
  ) {
    throw new AppError(400, 'Neplatné triedenie náhľadu');
  }
  const data = await getImportPreviewPage(
    req.admin!.id,
    req.params.previewId,
    page,
    limit,
    sortByValue as ImportPreviewSortBy,
    sortOrderValue as ImportPreviewSortOrder,
  );
  res.json({ success: true, data });
});

export const importConfirm = asyncHandler(async (req, res) => {
  const { previewId, allowUpdate } = req.body as {
    previewId?: string;
    allowUpdate?: boolean;
  };
  if (!previewId || typeof allowUpdate !== 'boolean') {
    throw new AppError(400, 'Chýba identifikátor náhľadu alebo voľba aktualizácie');
  }
  const data = await confirmImport(req.admin!.id, previewId, allowUpdate);
  res.status(202).json({ success: true, data });
});

export const getImportStatus = asyncHandler(async (req, res) => {
  const id = parseRecordId(req.params.id);
  if (id === null) throw new AppError(400, 'Neplatné číslo dávky importu');
  const data = await getImportBatch(id);
  if (!data) throw new AppError(404, 'Dávka importu sa nenašla');
  res.json({ success: true, data });
});

export const getImportRows = asyncHandler(async (req, res) => {
  const id = parseRecordId(req.params.id);
  if (id === null) throw new AppError(400, 'Neplatné číslo dávky importu');
  if (!(await getImportBatch(id))) throw new AppError(404, 'Dávka importu sa nenašla');
  const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
  const cursor = req.query.cursor === undefined ? 0 : Number(req.query.cursor);
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  if (
    !Number.isSafeInteger(limit) ||
    !Number.isSafeInteger(cursor) ||
    cursor > MAX_RECORD_ID ||
    !Number.isSafeInteger(page) ||
    page < 1
  )
    throw new AppError(400, 'Neplatné stránkovanie riadkov importu');
  const data = await listImportBatchRows(
    id,
    typeof req.query.outcome === 'string' ? req.query.outcome : undefined,
    limit,
    cursor,
    page,
  );
  res.json({ success: true, data });
});
