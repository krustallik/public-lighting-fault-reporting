import { pool } from '../db/pool.js';
import type { LightPointRow } from '../types/lightPoint.js';
import { createLightPoint, deleteLightPoint, updateLightPoint } from './lightPoints.service.js';
import { AppError } from '../utils/AppError.js';
import { clampInteger, parseRecordId } from '../utils/requestNumbers.js';
import { buildStreetLightFilters } from './adminStreetLightsFilters.js';

export type ReportCountPeriod = 'all' | '24h' | '7d' | '30d' | '90d';

export interface ListStreetLightsQuery {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: 'id' | 'inventory_number' | 'created_at' | 'updated_at' | 'report_count' | 'last_report';
  sortOrder?: 'asc' | 'desc';
  /** Time window for the per-lamp report counts; "all" (default) counts every stored report. */
  period?: ReportCountPeriod;
  /** Only lamps with at least one report in the period, so the page count has no empty pages. */
  reportedOnly?: boolean;
}

const SORT_COLUMNS: Record<string, string> = {
  id: 'id',
  inventory_number: 'inventory_number COLLATE "C"',
  created_at: 'created_at',
  updated_at: 'updated_at',
  report_count: 'report_count',
  last_report: 'last_report',
};

const PERIOD_SECONDS: Record<Exclude<ReportCountPeriod, 'all'>, number> = {
  '24h': 86_400,
  '7d': 604_800,
  '30d': 2_592_000,
  '90d': 7_776_000,
};

export async function listStreetLights(query: ListStreetLightsQuery) {
  const page = clampInteger(query.page, 1, 1_000_000, 1);
  const limit = clampInteger(query.limit, 1, 100, 20);
  const offset = (page - 1) * limit;
  const sortBy = query.sortBy && Object.hasOwn(SORT_COLUMNS, query.sortBy) ? SORT_COLUMNS[query.sortBy] : 'id';
  const sortOrder = query.sortOrder === 'desc' ? 'DESC' : 'ASC';
  const period = query.period ?? 'all';
  if (period !== 'all' && !Object.hasOwn(PERIOD_SECONDS, period)) throw new AppError(400, 'Neplatné obdobie');

  const { where, params } = buildStreetLightFilters(query);
  const countParams = [...params];
  const periodFilter =
    period === 'all'
      ? ''
      : ` AND submitted_at >= NOW() - ($${params.push(PERIOD_SECONDS[period])}::integer * INTERVAL '1 second')`;
  const pageParamIndex = params.length + 1;
  const reports = `${query.reportedOnly ? 'JOIN' : 'LEFT JOIN'} (
       SELECT light_point_id, COUNT(*)::integer AS report_count, MAX(submitted_at) AS last_report
         FROM fault_report_history
        WHERE target_kind = 'light-point'${periodFilter}
        GROUP BY light_point_id
     ) reports ON reports.light_point_id = light_points.id`;

  const countResult = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM light_points ${query.reportedOnly ? reports : ''} ${where}`,
    query.reportedOnly ? params : countParams,
  );
  const total = Number(countResult.rows[0]?.count ?? 0);

  const listParams = [...params, limit, offset];
  const { rows } = await pool.query<
    LightPointRow & {
      created_at: Date;
      updated_at: Date;
      report_count: number;
      last_report: Date | null;
    }
  >(
    `SELECT id, inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude,
            created_at, updated_at,
            COALESCE(reports.report_count, 0)::integer AS report_count,
            reports.last_report AS last_report
     FROM light_points
     ${reports}
     ${where}
     ORDER BY ${sortBy} ${sortOrder} NULLS LAST, id ASC
     LIMIT $${pageParamIndex} OFFSET $${pageParamIndex + 1}`,
    listParams,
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
  const numericId = parseRecordId(id);
  if (numericId === null) throw new AppError(400, 'Neplatné ID svetelného bodu');
  const { rows } = await pool.query<LightPointRow & { created_at: Date; updated_at: Date }>(
    `SELECT id, inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude,
            created_at, updated_at
     FROM light_points WHERE id = $1`,
    [numericId],
  );
  const row = rows[0];
  if (!row) {
    throw new AppError(404, 'Svetelný bod sa nenašiel');
  }
  return row;
}

export { createLightPoint, updateLightPoint, deleteLightPoint };
