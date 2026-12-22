import type { NextFunction, Request, Response } from 'express';
import type { CreateLightPointInput, UpdateLightPointInput } from '../types/lightPoint.js';
import * as streetLightsService from '../services/adminStreetLights.service.js';
import {
  buildImportPreview,
  confirmImport,
  getImportBatch,
  getImportPreviewPage,
  type ImportPreviewSortBy,
  type ImportPreviewSortOrder,
  listImportBatchRows,
} from '../services/streetLightsImport.service.js';
import { readImportSource, type ColumnMapping } from '../services/importSource/readImportSource.js';
import { streamStreetLightsExport } from '../services/streetLightsExport.service.js';
import { AppError } from '../utils/AppError.js';
import { MAX_RECORD_ID, parseRecordId, readNumber } from '../utils/requestNumbers.js';

export async function list(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await streetLightsService.listStreetLights({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 20,
      search: String(req.query.search || ''),
      sortBy: req.query.sortBy as streetLightsService.ListStreetLightsQuery['sortBy'],
      sortOrder: req.query.sortOrder === 'desc' ? 'desc' : 'asc',
      period: typeof req.query.period === 'string' ? req.query.period as streetLightsService.ReportCountPeriod : undefined,
      reportedOnly: req.query.reportedOnly === 'true',
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await streetLightsService.getStreetLightDetail(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function create(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as CreateLightPointInput & { inventoryNumber?: string };
    const input: CreateLightPointInput = {
      inventory_number: body.inventory_number ?? body.inventoryNumber ?? '',
      latitude: readNumber(body.latitude),
      longitude: readNumber(body.longitude),
    };
    const data = await streetLightsService.createLightPoint(input, req.admin?.id ?? null, req.admin?.username ?? null);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function update(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as UpdateLightPointInput & { inventoryNumber?: string };
    const input: UpdateLightPointInput = {
      inventory_number: body.inventory_number ?? body.inventoryNumber,
      ...(body.latitude === undefined ? {} : { latitude: readNumber(body.latitude) }),
      ...(body.longitude === undefined ? {} : { longitude: readNumber(body.longitude) }),
    };
    const data = await streetLightsService.updateLightPoint(req.params.id, input, req.admin?.id ?? null, req.admin?.username ?? null);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function remove(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await streetLightsService.deleteLightPoint(req.params.id, req.admin?.id ?? null, req.admin?.username ?? null);
    res.json({ success: true, message: 'Svetelný bod bol odstránený' });
  } catch (err) {
    next(err);
  }
}

/** `?columns=number,latitude,longitude` (zero-based) when the admin picked the columns by hand. */
function parseColumnChoice(value: unknown): ColumnMapping | undefined {
  if (value === undefined) return undefined;
  const parts = String(value).split(',').map(Number);
  if (parts.length !== 3 || !parts.every(Number.isSafeInteger)) throw new AppError(400, 'Neplatný výber stĺpcov');
  return { number: parts[0], latitude: parts[1], longitude: parts[2] };
}

export async function importPreview(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.file) {
      throw new AppError(400, 'Vyberte súbor na import');
    }
    const { rows, detected } = readImportSource(
      req.file.buffer,
      req.file.originalname,
      parseColumnChoice(req.query.columns),
      req.file.mimetype
    );
    const preview = await buildImportPreview(
      req.admin!.id,
      req.file.originalname,
      rows,
      req.admin!.username,
      Number(req.query.page) || 1,
      Number(req.query.limit) || 25
    );
    res.json({ success: true, data: { ...preview, detected } });
  } catch (err) {
    next(err);
  }
}

export async function getImportPreviewRows(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const limit = req.query.limit === undefined ? 25 : Number(req.query.limit);
    if (!Number.isSafeInteger(page) || !Number.isSafeInteger(limit)) throw new AppError(400, 'Neplatné stránkovanie náhľadu');
    const sortByValue = req.query.sortBy === undefined ? 'rowIndex' : String(req.query.sortBy);
    const sortOrderValue = req.query.sortOrder === undefined ? 'asc' : String(req.query.sortOrder);
    if (!['rowIndex', 'inventoryNumber', 'action', 'message'].includes(sortByValue) || !['asc', 'desc'].includes(sortOrderValue)) {
      throw new AppError(400, 'Neplatné triedenie náhľadu');
    }
    const data = await getImportPreviewPage(
      req.admin!.id, req.params.previewId, page, limit,
      sortByValue as ImportPreviewSortBy, sortOrderValue as ImportPreviewSortOrder
    );
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function importConfirm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { previewId, allowUpdate } = req.body as {
      previewId?: string;
      allowUpdate?: boolean;
    };
    if (!previewId || typeof allowUpdate !== 'boolean') {
      throw new AppError(400, 'Chýba identifikátor náhľadu alebo voľba aktualizácie');
    }
    const data = await confirmImport(req.admin!.id, previewId, allowUpdate);
    res.status(202).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getImportStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = parseRecordId(req.params.id);
    if (id === null) throw new AppError(400, 'Neplatné číslo dávky importu');
    const data = await getImportBatch(id);
    if (!data) throw new AppError(404, 'Dávka importu sa nenašla');
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function getImportRows(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = parseRecordId(req.params.id);
    if (id === null) throw new AppError(400, 'Neplatné číslo dávky importu');
    if (!await getImportBatch(id)) throw new AppError(404, 'Dávka importu sa nenašla');
    const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
    const cursor = req.query.cursor === undefined ? 0 : Number(req.query.cursor);
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isSafeInteger(limit) || !Number.isSafeInteger(cursor) || cursor > MAX_RECORD_ID || !Number.isSafeInteger(page) || page < 1) throw new AppError(400, 'Neplatné stránkovanie riadkov importu');
    const data = await listImportBatchRows(id, typeof req.query.outcome === 'string' ? req.query.outcome : undefined, limit, cursor, page);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function exportFile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const format = String(req.query.format || 'csv').toLowerCase();
    if (format !== 'csv' && format !== 'json' && format !== 'geojson') {
      throw new AppError(400, 'Neplatný formát exportu');
    }
    await streamStreetLightsExport(format, { search: String(req.query.search || '') }, res);
  } catch (err) {
    next(err);
  }
}
