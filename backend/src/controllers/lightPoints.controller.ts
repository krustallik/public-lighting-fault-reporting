import * as lightPointsService from '../services/lightPoints.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getAll = asyncHandler(async (_req, res) => {
  const rawBbox = _req.query.bbox;
  const data =
    rawBbox === undefined
      ? await lightPointsService.getAllLightPoints()
      : typeof rawBbox === 'string'
        ? await lightPointsService.getLightPointsInViewport(rawBbox.split(',').map(Number))
        : await lightPointsService.getLightPointsInViewport([]);
  res.json({ success: true, data });
});

export const getById = asyncHandler(async (req, res) => {
  const data = await lightPointsService.getLightPointById(req.params.id);
  if (!data) {
    res.status(404).json({ success: false, message: 'Svetelný bod sa nenašiel' });
    return;
  }
  res.json({ success: true, data });
});
