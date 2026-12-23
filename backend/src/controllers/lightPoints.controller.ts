import { readLampList } from '../services/lampList.js';
import * as lightPointsService from '../services/lightPoints.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getAll = asyncHandler(async (req, res) => {
  const { plain, gzip } = await readLampList();
  const compressed = req.acceptsEncodings('gzip') === 'gzip';
  res.type('json').vary('Accept-Encoding');
  if (compressed) res.setHeader('Content-Encoding', 'gzip');
  res.end(compressed ? gzip : plain);
});

export const getById = asyncHandler(async (req, res) => {
  const data = await lightPointsService.getLightPointById(req.params.id);
  if (!data) {
    res.status(404).json({ success: false, message: 'Svetelný bod sa nenašiel' });
    return;
  }
  res.json({ success: true, data });
});
