import type { PoolClient } from 'pg';
import type { PreviousFaultSummary } from './automaticNotes.js';

export const FAULT_HISTORY_SUMMARY_SQL = `SELECT
             COUNT(*) FILTER (WHERE submitted_at >= $2::timestamptz - interval '72 hours')::text AS recent_count,
             COUNT(*) FILTER (WHERE submitted_at >= $2::timestamptz - interval '720 hours')::text AS recurring_count,
             MAX(submitted_at) AS latest_previous_at,
             MAX(submitted_at) >= $2::timestamptz - interval '168 hours' AS latest_previous_within_days
           FROM fault_report_history
           WHERE light_point_id = $1
             AND submitted_at >= $2::timestamptz - interval '720 hours'
             AND submitted_at < $2::timestamptz`;

/** How often the lamp was reported before `submittedAt`, counted by the database clock. */
export async function countPreviousReports(
  client: PoolClient,
  lightPointId: number,
  submittedAt: string,
): Promise<PreviousFaultSummary> {
  const {
    rows: [row],
  } = await client.query<{
    recent_count: string;
    recurring_count: string;
    latest_previous_at: Date | null;
    latest_previous_within_days: boolean | null;
  }>(FAULT_HISTORY_SUMMARY_SQL, [lightPointId, submittedAt]);
  return {
    recentCount: Number(row?.recent_count ?? 0),
    recurringCount: Number(row?.recurring_count ?? 0),
    latestPreviousAt: row?.latest_previous_at ?? null,
    latestPreviousWithinDays: row?.latest_previous_within_days ?? null,
  };
}
