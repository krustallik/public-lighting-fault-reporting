import { pool } from '../db/pool.js';
import type { LightPointRow } from '../types/lightPoint.js';
import {
  createLightPoint,
  deleteLightPoint,
  getLightPointById,
  updateLightPoint,
} from './lightPoints.service.js';
import { AppError } from '../utils/AppError.js';
import { buildStreetLightFilters } from './adminStreetLightsFilters.js';

export interface ListStreetLightsQuery {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: 'id' | 'inventory_number' | 'created_at' | 'updated_at';
  sortOrder?: 'asc' | 'desc';
}

const SORT_COLUMNS: Record<string, string> = {
  id: 'id',
  inventory_number: 'inventory_number COLLATE "C"',
  created_at: 'created_at',
  updated_at: 'updated_at',
};

export async function listStreetLights(query: ListStreetLightsQuery) {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));
  const offset = (page - 1) * limit;
  const sortBy = SORT_COLUMNS[query.sortBy ?? 'id'] ?? 'id';
  const sortOrder = query.sortOrder === 'desc' ? 'DESC' : 'ASC';

  const { where, params } = buildStreetLightFilters(query);
  const pageParamIndex = params.length + 1;

  const countResult = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM light_points ${where}`,
    params
  );
  const total = Number(countResult.rows[0]?.count ?? 0);

  const listParams = [...params, limit, offset];
  const { rows } = await pool.query<LightPointRow & { created_at: Date; updated_at: Date }>(
    `SELECT id, inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude,
            created_at, updated_at
     FROM light_points
     ${where}
     ORDER BY ${sortBy} ${sortOrder} NULLS LAST, id ASC
     LIMIT $${pageParamIndex} OFFSET $${pageParamIndex + 1}`,
    listParams
  );

  return {
    items: rows,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function getStreetLightDetail(id: string | number) {
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    throw new AppError(400, 'Invalid street light id');
  }
  const { rows } = await pool.query<LightPointRow & { created_at: Date; updated_at: Date }>(
    `SELECT id, inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude,
            created_at, updated_at
     FROM light_points WHERE id = $1`,
    [numericId]
  );
  const row = rows[0];
  if (!row) {
    throw new AppError(404, 'Street light not found');
  }
  return row;
}

export { createLightPoint, updateLightPoint, deleteLightPoint, getLightPointById };
