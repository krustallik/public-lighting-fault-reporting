import type { Pool } from 'pg';
import { kosiceServiceAreaClassifier, type ServiceAreaClassification } from '../../domain/serviceArea.js';
import { recordSubmission } from './recordSubmission.js';
import type {
  AuthorizeSubmission,
  DeliverReport,
  FaultHistoryAdminRow,
  FaultHistoryRecordResult,
  FaultHistoryStore,
  FaultHistorySubmissionInput,
} from './types.js';

export class PostgresFaultHistoryStore implements FaultHistoryStore {
  constructor(
    private readonly pool: Pick<Pool, 'connect' | 'query'>,
    private readonly classifyArea: (point: unknown) => ServiceAreaClassification = kosiceServiceAreaClassifier,
  ) {}

  recordSubmission(
    input: FaultHistorySubmissionInput,
    authorize?: AuthorizeSubmission,
    deliver?: DeliverReport,
  ): Promise<FaultHistoryRecordResult> {
    return recordSubmission(input, { pool: this.pool, classifyArea: this.classifyArea, authorize, deliver });
  }

  async cleanupExpiredSubmissionAttempts(limit = 500): Promise<number> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
      throw new RangeError('Submission attempt cleanup limit must be between 1 and 1000.');
    }
    const result = await this.pool.query(
      `WITH expired AS (
         SELECT attempt_id, expires_at
           FROM report_submission_attempts
          WHERE expires_at <= clock_timestamp()
          ORDER BY expires_at, attempt_id
          LIMIT $1
       )
       DELETE FROM report_submission_attempts attempt
        USING expired
        WHERE attempt.attempt_id = expired.attempt_id
          AND attempt.expires_at = expired.expires_at
          AND attempt.expires_at <= clock_timestamp()`,
      [limit],
    );
    return result.rowCount ?? 0;
  }

  /**
   * A delivery cut short by a crash has no report in the history. After a while it is recorded as unconfirmed,
   * so that the administrator sees it even if the resident never comes back.
   */
  async recordInterruptedDeliveries(): Promise<void> {
    await this.pool.query(
      `WITH interrupted AS (
         SELECT attempt_id, attempted_at, light_point_id, fault_type_code
           FROM report_deliveries
          WHERE history_id IS NULL AND attempted_at < clock_timestamp() - interval '5 minutes'
          ORDER BY attempted_at LIMIT 100
          FOR UPDATE SKIP LOCKED
       ), recorded AS (
         INSERT INTO fault_report_history (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom)
         SELECT interrupted.attempted_at, 2, interrupted.fault_type_code, 'light-point', lamp.id, lamp.geom
           FROM interrupted JOIN light_points lamp ON lamp.id = interrupted.light_point_id
         RETURNING id, submitted_at, light_point_id
       )
       UPDATE report_deliveries delivery SET history_id = recorded.id
         FROM interrupted JOIN recorded
           ON recorded.submitted_at = interrupted.attempted_at AND recorded.light_point_id = interrupted.light_point_id
        WHERE delivery.attempt_id = interrupted.attempt_id`,
    );
  }

  async listHistory(input: {
    limit: number;
    offset: number;
  }): Promise<{ items: FaultHistoryAdminRow[]; total: number }> {
    const client = await this.pool.connect();
    try {
      const count = await client.query<{ total: string }>('SELECT COUNT(*)::text AS total FROM fault_report_history');
      const rows = await client.query<FaultHistoryAdminRow>(
        `SELECT history.id::text, history.submitted_at, history.service_code,
                history.fault_type_code, history.light_point_id, lamp.inventory_number,
                ST_Y(history.target_geom)::float8 AS latitude, ST_X(history.target_geom)::float8 AS longitude,
                history.automatic_notes, delivery.status AS delivery_status, delivery.code AS delivery_code
           FROM fault_report_history history
           LEFT JOIN light_points lamp ON lamp.id = history.light_point_id
           LEFT JOIN report_deliveries delivery ON delivery.history_id = history.id
          ORDER BY history.submitted_at DESC, history.id DESC
          LIMIT $1 OFFSET $2`,
        [input.limit, input.offset],
      );
      return { items: rows.rows, total: Number(count.rows[0]?.total ?? 0) };
    } finally {
      client.release();
    }
  }
}
