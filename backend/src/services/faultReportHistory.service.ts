import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AUSEMIO_FAULT_TYPE_VALUES } from '../config/ausemioFormOptions.js';
import {
  resolveReportLamp,
  type ResolvedReportLamp,
} from '../domain/reportTarget.js';
import type { DeliveryOutcome } from '../integrations/ausemio/ausemioSubmitter.js';
import { kosiceServiceAreaClassifier, type ServiceAreaClassification } from '../domain/serviceArea.js';

export const FAULT_RECURRENCE_THRESHOLDS = {
  recentDays: 3,
  recentMinimum: 2,
  recurringDays: 30,
  recurringMinimum: 5,
  previousDays: 7,
} as const;

/** How long a report without an answer from the city must wait before it may be sent again. */
export const DELIVERY_RETRY_SECONDS = 600;

export const FAULT_HISTORY_SUMMARY_SQL = `SELECT
             COUNT(*) FILTER (WHERE submitted_at >= $2::timestamptz - interval '72 hours')::text AS recent_count,
             COUNT(*) FILTER (WHERE submitted_at >= $2::timestamptz - interval '720 hours')::text AS recurring_count,
             MAX(submitted_at) AS latest_previous_at,
             MAX(submitted_at) >= $2::timestamptz - interval '168 hours' AS latest_previous_within_days
           FROM fault_report_history
           WHERE light_point_id = $1
             AND submitted_at >= $2::timestamptz - interval '720 hours'
             AND submitted_at < $2::timestamptz`;

export interface FaultHistorySubmissionInput {
  submissionAttemptId?: string;
  /** The selected inventory lamp. Its coordinates and number are read from PostgreSQL, never from the client. */
  lightPointId: number;
  detailDescription?: string;
  faultTypeCode?: string;
}

export interface PreviousFaultSummary {
  recentCount: number;
  recurringCount: number;
  latestPreviousAt: Date | string | null;
  latestPreviousWithinDays?: boolean | null;
}

export interface OperatorReportPayload {
  serviceCode: 2;
  faultTypeCode?: string;
  /** Resolved server-side; the AUSEMIO text carries its ID and coordinates. */
  lamp: ResolvedReportLamp;
  additionalInfo: string;
  /** Set only when the report goes to the city; the same for every repeat of it. */
  deliveryCode?: string;
}

export interface FaultHistoryRecordResult {
  authorized: boolean;
  /** True when this opaque client attempt already has an anonymous history receipt. */
  duplicate?: boolean;
  /** The city refused the report. Nothing new was recorded, so the resident may send it again. */
  undelivered?: boolean;
  /** Absent for a report that was not forwarded. */
  delivery?: 'sent' | 'unconfirmed';
  /** With `unconfirmed`: when the same attempt may be sent again. */
  retryAfterSeconds?: number;
  id?: string;
  receiptId?: string;
  submittedAt?: string;
  automaticNotes?: string[];
  /** Built in memory for the operator boundary and deliberately omitted from HTTP responses/storage. */
  operatorPayload?: OperatorReportPayload;
}

export interface FaultHistoryStore {
  recordSubmission(
    input: FaultHistorySubmissionInput,
    authorize?: (client: PoolClient) => Promise<boolean>,
    /**
     * Sends the report to the city. A trace is stored before the call. When refused, nothing stays recorded;
     * without a clear answer the report is recorded as unconfirmed and is not sent again for a while.
     */
    deliver?: (payload: OperatorReportPayload) => Promise<DeliveryOutcome>
  ): Promise<FaultHistoryRecordResult>;
  listHistory(input: { limit: number; offset: number }): Promise<{
    items: FaultHistoryAdminRow[];
    total: number;
  }>;
}

export interface FaultHistoryAdminRow {
  id: string;
  submitted_at: string;
  service_code: 2;
  fault_type_code: string | null;
  light_point_id: number | null;
  /** The number on the pole; null once the lamp is deleted. */
  inventory_number: string | null;
  latitude: number | null;
  longitude: number | null;
  automatic_notes: string[];
  /** Null when the report was not forwarded to the city. */
  delivery_status: 'sent' | 'unconfirmed' | null;
  delivery_code: string | null;
}

export class FaultHistoryInputError extends Error {
  constructor(readonly code: 'invalid_fault_code' | 'invalid_submission_attempt_id' | 'invalid_light_point') {
    super(code);
    this.name = 'FaultHistoryInputError';
  }
}

function validateSubmission(input: FaultHistorySubmissionInput): void {
  if (typeof input.lightPointId !== 'number' || !Number.isSafeInteger(input.lightPointId) || input.lightPointId <= 0) {
    throw new FaultHistoryInputError('invalid_light_point');
  }
  if (input.submissionAttemptId !== undefined &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.submissionAttemptId)) {
    throw new FaultHistoryInputError('invalid_submission_attempt_id');
  }
  if (input.faultTypeCode && !(AUSEMIO_FAULT_TYPE_VALUES as readonly string[]).includes(input.faultTypeCode)) {
    throw new FaultHistoryInputError('invalid_fault_code');
  }
}

function formatOperatorTimestamp(value: Date): string {
  const timestamp = new Intl.DateTimeFormat('sk-SK', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Europe/Bratislava',
  }).format(value);
  return `${timestamp} (Europe/Bratislava)`;
}

export function buildAutomaticFaultNotes(
  summary: PreviousFaultSummary,
  submittedAt: Date,
  target?: HistoryTarget
): string[] {
  if (target?.kind !== 'light-point') return [];
  const { recentDays, recentMinimum, recurringDays, recurringMinimum, previousDays } = FAULT_RECURRENCE_THRESHOLDS;
  const notes: string[] = [];
  const targetLabel = target.inventoryNumber
    ? `na svetelnom bode ${target.inventoryNumber}`
    : `na evidovanom svietidle #${target.lightPointId}`;
  if (summary.recurringCount >= recurringMinimum) {
    const recentClause = summary.recentCount >= recentMinimum
      ? `, z toho ${summary.recentCount} za posledné ${recentDays} dni`
      : '';
    notes.push(`Opakované hlásenia ${targetLabel}: ${summary.recurringCount} predchádzajúcich hlásení za posledných ${recurringDays} dní${recentClause}.`);
  } else if (summary.recentCount >= recentMinimum) {
    // Always 2 to 4 here (five would be a recurring note), which Slovak counts in this form.
    notes.push(`${summary.recentCount} predchádzajúce hlásenia ${targetLabel} za posledné ${recentDays} dni.`);
  } else if (summary.latestPreviousAt) {
    const latestPreviousAt = summary.latestPreviousAt instanceof Date
      ? summary.latestPreviousAt
      : new Date(summary.latestPreviousAt);
    const ageMs = submittedAt.getTime() - latestPreviousAt.getTime();
    const isWithinPreviousDays = summary.latestPreviousWithinDays ??
      (ageMs >= 0 && ageMs <= previousDays * 24 * 60 * 60 * 1000);
    if (isWithinPreviousDays) {
      notes.push(`Posledné predchádzajúce hlásenie ${targetLabel}: ${formatOperatorTimestamp(latestPreviousAt)}.`);
    }
  }
  return notes;
}

export function buildOperatorAdditionalInfo(
  originalDescription: string | undefined,
  automaticNotes: readonly string[]
): string {
  const original = originalDescription?.trim() ?? '';
  const generated = automaticNotes.length
    ? `Automatické poznámky pre operátora: ${automaticNotes.join(' ')}`
    : '';
  return [original, generated].filter(Boolean).join('\n\n');
}

type HistoryTarget = { kind: 'light-point'; lightPointId: number; inventoryNumber?: string };

interface EarlierDelivery {
  code: string;
  status: 'sent' | 'unconfirmed';
  history_id: string | null;
  light_point_id: number;
  /** As text: a JavaScript date would lose the microseconds. */
  attempted_at: string;
  wait_seconds: number;
}

const EARLIER_DELIVERY_SQL = `SELECT code, status, history_id::text, light_point_id, attempted_at::text,
         GREATEST(0, CEIL($2 - EXTRACT(EPOCH FROM clock_timestamp() - attempted_at)))::int AS wait_seconds
    FROM report_deliveries WHERE attempt_id = $1`;

/** Short enough to read aloud, e.g. `7F3A-21`. */
function createDeliveryCode(): string {
  const hex = randomBytes(3).toString('hex').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

export class PostgresFaultHistoryStore implements FaultHistoryStore {
  constructor(
    private readonly pool: Pick<Pool, 'connect' | 'query'>,
    private readonly classifyArea: (point: unknown) => ServiceAreaClassification = kosiceServiceAreaClassifier
  ) {}

  async recordSubmission(
    input: FaultHistorySubmissionInput,
    authorize?: (client: PoolClient) => Promise<boolean>,
    deliver?: (payload: OperatorReportPayload) => Promise<DeliveryOutcome>
  ): Promise<FaultHistoryRecordResult> {
    validateSubmission(input);
    // PostgreSQL UUID input is case-insensitive. Canonicalize before deriving
    // the advisory-lock key so accepted spellings of one UUID serialize too.
    const attemptId = input.submissionAttemptId?.toLowerCase();
    const client = await this.pool.connect();
    let transactionOpen = false;
    let earlier: EarlierDelivery | undefined;
    try {
      await client.query('BEGIN');
      transactionOpen = true;
      if (attemptId) {
        // Serialize retries of one opaque client draft, including the interval
        // between a successful commit and a lost HTTP response.
        await client.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [194733, attemptId]);
        earlier = (await client.query<EarlierDelivery>(EARLIER_DELIVERY_SQL, [attemptId, DELIVERY_RETRY_SECONDS])).rows[0];
        const waiting = earlier?.status === 'unconfirmed' && deliver !== undefined && earlier.wait_seconds > 0;
        if (earlier && (waiting || (earlier.history_id && (earlier.status === 'sent' || !deliver)))) {
          await client.query('COMMIT');
          transactionOpen = false;
          return {
            authorized: true,
            duplicate: true,
            ...(earlier.history_id ? { id: earlier.history_id } : {}),
            receiptId: attemptId,
            automaticNotes: [],
            ...(earlier.status === 'sent' ? { delivery: 'sent' as const } : {}),
            ...(waiting ? { delivery: 'unconfirmed' as const, retryAfterSeconds: earlier.wait_seconds } : {}),
          };
        }
        const existing = earlier ? { rows: [] } : await client.query<{ id: string; submitted_at: string }>(
          `SELECT history.id::text,
                  to_char(history.submitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS submitted_at
             FROM report_submission_attempts attempt
             JOIN fault_report_history history ON history.id = attempt.history_id
            WHERE attempt.attempt_id = $1 AND attempt.expires_at > clock_timestamp()`,
          [attemptId]
        );
        if (existing.rows[0]) {
          await client.query('COMMIT');
          transactionOpen = false;
          return {
            authorized: true,
            duplicate: true,
            id: existing.rows[0].id,
            submittedAt: existing.rows[0].submitted_at,
            receiptId: attemptId,
            automaticNotes: [],
          };
        }
        await client.query(
          'DELETE FROM report_submission_attempts WHERE attempt_id = $1 AND expires_at <= clock_timestamp()',
          [attemptId]
        );
      }
      // A lamp deleted since the resident selected it is a 404 here: nothing is inserted.
      const lamp = await resolveReportLamp(earlier?.light_point_id ?? input.lightPointId, {
        async findLamp(id) {
          const result = await client.query<{ inventory_number: string; latitude: string; longitude: string }>(
            `SELECT inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude
               FROM light_points WHERE id = $1 FOR UPDATE`, [id]
          );
          const row = result.rows[0];
          return row
            ? { inventoryNumber: row.inventory_number, latitude: Number(row.latitude), longitude: Number(row.longitude) }
            : null;
        },
      }, this.classifyArea);

      // A repeat of a recorded report was authorized the first time.
      const recordedId = earlier?.history_id ?? undefined;
      if (!recordedId && authorize && !await authorize(client)) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return { authorized: false };
      }

      const timestampResult = await client.query<{ submitted_at: string }>(
        `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS submitted_at`
      );
      const submittedAt = timestampResult.rows[0]?.submitted_at;
      const submittedAtDate = submittedAt ? new Date(submittedAt) : null;
      if (!submittedAtDate || Number.isNaN(submittedAtDate.getTime())) {
        throw new Error('Database submission timestamp unavailable.');
      }

      const summaryResult = await client.query<{
        recent_count: string;
        recurring_count: string;
        latest_previous_at: Date | null;
        latest_previous_within_days: boolean | null;
      }>(
        FAULT_HISTORY_SUMMARY_SQL,
        [lamp.lightPointId, submittedAt]
      );
      const row = summaryResult.rows[0];
      const summary: PreviousFaultSummary = {
        recentCount: Number(row?.recent_count ?? 0),
        recurringCount: Number(row?.recurring_count ?? 0),
        latestPreviousAt: row?.latest_previous_at ?? null,
        latestPreviousWithinDays: row?.latest_previous_within_days ?? null,
      };
      const automaticNotes = buildAutomaticFaultNotes(
        summary, submittedAtDate, { kind: 'light-point', lightPointId: lamp.lightPointId, inventoryNumber: lamp.inventoryNumber }
      );

      const deliveryCode = deliver ? earlier?.code ?? createDeliveryCode() : undefined;
      const operatorPayload: OperatorReportPayload = {
        serviceCode: 2,
        ...(input.faultTypeCode ? { faultTypeCode: input.faultTypeCode } : {}),
        lamp,
        additionalInfo: buildOperatorAdditionalInfo(input.detailDescription, automaticNotes),
        ...(deliveryCode ? { deliveryCode } : {}),
      };

      // Reports carry no locality or location block any more; those columns stay NULL.
      const inserted = recordedId ? undefined : await client.query<{ id: string; submitted_at: string }>(
        `INSERT INTO fault_report_history
           (submitted_at, service_code, locality, location_block_code, fault_type_code,
            target_kind, light_point_id, target_geom, automatic_notes)
         VALUES ($1, 2, NULL, NULL, $2, 'light-point', $3,
                 ST_SetSRID(ST_MakePoint($5::double precision, $4::double precision), 4326),
                 $6::text[])
         RETURNING id::text,
                   to_char(submitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS submitted_at`,
        [submittedAt, input.faultTypeCode ?? null, lamp.lightPointId,
          lamp.latitude, lamp.longitude, automaticNotes]
      );
      const historyId = recordedId ?? inserted?.rows[0]?.id;
      if (attemptId && inserted) {
        await client.query(
          'INSERT INTO report_submission_attempts (attempt_id, history_id) VALUES ($1, $2)',
          [attemptId, historyId]
        );
      }
      let outcome: DeliveryOutcome | undefined;
      const deliveryId = attemptId ?? randomUUID();
      if (deliver) {
        // On its own connection: this must survive whatever happens to the open transaction.
        await this.pool.query(
          `INSERT INTO report_deliveries (attempt_id, code, light_point_id, fault_type_code) VALUES ($1, $2, $3, $4)
           ON CONFLICT (attempt_id) DO UPDATE SET attempted_at = clock_timestamp()`,
          [deliveryId, deliveryCode, lamp.lightPointId, input.faultTypeCode ?? null]
        );
        outcome = await deliver(operatorPayload);
        if (outcome === 'refused') {
          await client.query('ROLLBACK');
          transactionOpen = false;
          // The refusal concerns this try only; an earlier one without an answer may still have arrived.
          if (earlier) await client.query('UPDATE report_deliveries SET attempted_at = $2 WHERE attempt_id = $1', [deliveryId, earlier.attempted_at]);
          else await client.query('DELETE FROM report_deliveries WHERE attempt_id = $1', [deliveryId]);
          return { authorized: true, undelivered: true };
        }
      }
      if (deliver || earlier) {
        await client.query(
          `UPDATE report_deliveries SET history_id = $2, status = $3 WHERE attempt_id = $1`,
          [deliveryId, historyId, outcome === 'accepted' ? 'sent' : 'unconfirmed']
        );
      }
      await client.query('COMMIT');
      transactionOpen = false;
      return {
        authorized: true,
        id: historyId,
        ...(attemptId ? { receiptId: attemptId } : {}),
        submittedAt: inserted?.rows[0]?.submitted_at,
        automaticNotes,
        operatorPayload,
        ...(outcome === 'accepted' ? { delivery: 'sent' as const } : {}),
        ...(outcome === 'unknown' ? { delivery: 'unconfirmed' as const, retryAfterSeconds: DELIVERY_RETRY_SECONDS } : {}),
      };
    } catch (error) {
      if (transactionOpen) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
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
      [limit]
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
        WHERE delivery.attempt_id = interrupted.attempt_id`
    );
  }

  async listHistory(input: { limit: number; offset: number }): Promise<{ items: FaultHistoryAdminRow[]; total: number }> {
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
          LIMIT $1 OFFSET $2`, [input.limit, input.offset]
      );
      return { items: rows.rows, total: Number(count.rows[0]?.total ?? 0) };
    } finally {
      client.release();
    }
  }
}
