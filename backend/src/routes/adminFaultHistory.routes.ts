import { Router } from 'express';
import { pool } from '../db/pool.js';
import { PostgresFaultHistoryStore } from '../services/faultHistory/faultHistoryStore.js';
import { AppError } from '../utils/AppError.js';
import { getAdminDashboardOverview } from '../services/adminDashboard.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();
const history = new PostgresFaultHistoryStore(pool);

router.get(
  '/overview',
  asyncHandler(async (_request, response) => {
    response.json({ success: true, data: await getAdminDashboardOverview() });
  }),
);

router.get(
  '/history',
  asyncHandler(async (request, response) => {
    const limit = request.query.limit === undefined ? 25 : Number(request.query.limit);
    const requestedOffset = request.query.offset === undefined ? 0 : Number(request.query.offset);
    if (request.query.page === undefined && (!Number.isSafeInteger(requestedOffset) || requestedOffset < 0)) {
      throw new AppError(400, 'Neplatná strana histórie hlásení.');
    }
    const page =
      request.query.page === undefined ? Math.floor(requestedOffset / limit) + 1 : Number(request.query.page);
    const offset = (page - 1) * limit;
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    ) {
      throw new AppError(400, 'Neplatná strana histórie hlásení.');
    }
    const data = await history.listHistory({ limit, offset });
    response.json({
      success: true,
      data: { ...data, pagination: { page, limit, total: data.total, totalPages: Math.ceil(data.total / limit) || 1 } },
    });
  }),
);

export default router;
