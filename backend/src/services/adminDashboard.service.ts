import { pool } from '../db/pool.js';

export interface AdminDashboardRecentReport {
  id: string;
  submitted_at: string;
  light_point_id: number | null;
  inventory_number: string | null;
  latitude: number | null;
  longitude: number | null;
  fault_type_code: string | null;
  automatic_notes: string[];
}

export async function getAdminDashboardOverview() {
  const [metrics, recent] = await Promise.all([
    pool.query<{
      inventory_total: string;
      reports_24h: string;
      reports_7d: string;
      reports_30d: string;
    }>(
      `WITH bounds AS (SELECT clock_timestamp() AS now)
       SELECT
         (SELECT COUNT(*)::text FROM light_points) AS inventory_total,
         COUNT(*) FILTER (WHERE history.submitted_at >= bounds.now - INTERVAL '24 hours')::text AS reports_24h,
         COUNT(*) FILTER (WHERE history.submitted_at >= bounds.now - INTERVAL '7 days')::text AS reports_7d,
         COUNT(*) FILTER (WHERE history.submitted_at >= bounds.now - INTERVAL '30 days')::text AS reports_30d
       FROM bounds
       LEFT JOIN fault_report_history history ON history.submitted_at <= bounds.now`,
    ),
    pool.query<AdminDashboardRecentReport>(
      `SELECT history.id::text, history.submitted_at, history.light_point_id, lamp.inventory_number,
              ST_Y(history.target_geom)::float8 AS latitude, ST_X(history.target_geom)::float8 AS longitude,
              history.fault_type_code, history.automatic_notes,
              delivery.status AS delivery_status, delivery.code AS delivery_code
         FROM fault_report_history history
         LEFT JOIN light_points lamp ON lamp.id = history.light_point_id
         LEFT JOIN report_deliveries delivery ON delivery.history_id = history.id
        ORDER BY history.submitted_at DESC, history.id DESC
        LIMIT 8`,
    ),
  ]);

  const row = metrics.rows[0];
  return {
    inventoryTotal: Number(row?.inventory_total ?? 0),
    reports24h: Number(row?.reports_24h ?? 0),
    reports7d: Number(row?.reports_7d ?? 0),
    reports30d: Number(row?.reports_30d ?? 0),
    recent: recent.rows,
  };
}
