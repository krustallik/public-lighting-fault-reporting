import type { CreateLightPointInput, UpdateLightPointInput } from '../types/lightPoint.js';
import * as streetLightsService from '../services/adminStreetLights.service.js';
import { streamStreetLightsExport } from '../services/streetLightsExport.service.js';
import { AppError } from '../utils/AppError.js';
import { readNumber } from '../utils/requestNumbers.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const list = asyncHandler(async (req, res) => {
  const data = await streetLightsService.listStreetLights({
    page: Number(req.query.page) || 1,
    limit: Number(req.query.limit) || 20,
    search: String(req.query.search || ''),
    sortBy: req.query.sortBy as streetLightsService.ListStreetLightsQuery['sortBy'],
    sortOrder: req.query.sortOrder === 'desc' ? 'desc' : 'asc',
    period:
      typeof req.query.period === 'string' ? (req.query.period as streetLightsService.ReportCountPeriod) : undefined,
    reportedOnly: req.query.reportedOnly === 'true',
  });
  res.json({ success: true, data });
});

export const getById = asyncHandler(async (req, res) => {
  const data = await streetLightsService.getStreetLightDetail(req.params.id);
  res.json({ success: true, data });
});

export const create = asyncHandler(async (req, res) => {
  const body = req.body as CreateLightPointInput & { inventoryNumber?: string };
  const input: CreateLightPointInput = {
    inventory_number: body.inventory_number ?? body.inventoryNumber ?? '',
    latitude: readNumber(body.latitude),
    longitude: readNumber(body.longitude),
    allow_outside: body.allow_outside === true,
  };
  const data = await streetLightsService.createLightPoint(input, req.admin?.id ?? null, req.admin?.username ?? null);
  res.status(201).json({ success: true, data });
});

export const update = asyncHandler(async (req, res) => {
  const body = req.body as UpdateLightPointInput & { inventoryNumber?: string };
  const input: UpdateLightPointInput = {
    inventory_number: body.inventory_number ?? body.inventoryNumber,
    ...(body.latitude === undefined ? {} : { latitude: readNumber(body.latitude) }),
    ...(body.longitude === undefined ? {} : { longitude: readNumber(body.longitude) }),
    ...(typeof body.updated_at === 'string' ? { updated_at: body.updated_at } : {}),
    allow_outside: body.allow_outside === true,
  };
  const data = await streetLightsService.updateLightPoint(
    req.params.id,
    input,
    req.admin?.id ?? null,
    req.admin?.username ?? null,
  );
  res.json({ success: true, data });
});

export const remove = asyncHandler(async (req, res) => {
  await streetLightsService.deleteLightPoint(req.params.id, req.admin?.id ?? null, req.admin?.username ?? null);
  res.json({ success: true, message: 'Svetelný bod bol odstránený' });
});

export const exportFile = asyncHandler(async (req, res) => {
  const format = String(req.query.format || 'csv').toLowerCase();
  if (format !== 'csv' && format !== 'json' && format !== 'geojson') {
    throw new AppError(400, 'Neplatný formát exportu');
  }
  await streamStreetLightsExport(format, { search: String(req.query.search || '') }, res);
});
