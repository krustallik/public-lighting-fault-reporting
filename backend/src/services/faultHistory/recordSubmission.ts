import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AUSEMIO_FAULT_TYPES } from '../../config/ausemioForm.js';
import { inTransaction } from '../../db/transaction.js';
import { resolveReportLamp, type LightPointRepository, type ResolvedReportLamp } from '../../domain/reportTarget.js';
import type { ServiceAreaClassification } from '../../domain/serviceArea.js';
import { isUuid } from '../../utils/requestNumbers.js';
import { buildAutomaticFaultNotes, buildOperatorAdditionalInfo } from './automaticNotes.js';
import {
  createDeliveryCode,
  DELIVERY_RETRY_SECONDS,
  findEarlierDelivery,
  noteDeliveryRefused,
  noteDeliveryResult,
  noteDeliveryStarted,
  type EarlierDelivery,
} from './deliveries.js';
import { countPreviousReports } from './previousReports.js';
import {
  FaultHistoryInputError,
  type AuthorizeSubmission,
  type DeliverReport,
  type FaultHistoryRecordResult,
  type FaultHistorySubmissionInput,
  type OperatorReportPayload,
} from './types.js';

const ATTEMPT_LOCK = 194733;
const UTC_TIMESTAMP = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

interface RecordContext {
  pool: Pick<Pool, 'connect' | 'query'>;
  classifyArea: (point: unknown) => ServiceAreaClassification;
  authorize?: AuthorizeSubmission;
  deliver?: DeliverReport;
}

/** Undoes the open transaction and still answers with a result. */
class NothingRecorded extends Error {
  constructor(readonly result: FaultHistoryRecordResult) {
    super('The report was not recorded.');
  }
}

function validateSubmission(input: FaultHistorySubmissionInput): void {
  if (typeof input.lightPointId !== 'number' || !Number.isSafeInteger(input.lightPointId) || input.lightPointId <= 0) {
    throw new FaultHistoryInputError('invalid_light_point');
  }
  if (input.submissionAttemptId !== undefined && !isUuid(input.submissionAttemptId)) {
    throw new FaultHistoryInputError('invalid_submission_attempt_id');
  }
  if (input.faultTypeCode && !(AUSEMIO_FAULT_TYPES as readonly string[]).includes(input.faultTypeCode)) {
    throw new FaultHistoryInputError('invalid_fault_code');
  }
}

/** The answer to a repeat that has nothing left to do; undefined when the report has to be processed. */
async function answerRepeat(
  client: PoolClient,
  attemptId: string,
  earlier: EarlierDelivery | undefined,
  delivers: boolean,
): Promise<FaultHistoryRecordResult | undefined> {
  const repeat = { authorized: true, duplicate: true, receiptId: attemptId, automaticNotes: [] };
  if (earlier) {
    const waiting = delivers && earlier.status === 'unconfirmed' && earlier.wait_seconds > 0;
    const settled = earlier.history_id !== null && (earlier.status === 'sent' || !delivers);
    if (!waiting && !settled) return undefined;
    return {
      ...repeat,
      ...(earlier.history_id ? { id: earlier.history_id } : {}),
      ...(earlier.status === 'sent' ? { delivery: 'sent' as const } : {}),
      ...(waiting ? { delivery: 'unconfirmed' as const, retryAfterSeconds: earlier.wait_seconds } : {}),
    };
  }
  const {
    rows: [recorded],
  } = await client.query<{ id: string; submitted_at: string }>(
    `SELECT history.id::text, to_char(history.submitted_at AT TIME ZONE 'UTC', ${UTC_TIMESTAMP}) AS submitted_at
       FROM report_submission_attempts attempt
       JOIN fault_report_history history ON history.id = attempt.history_id
      WHERE attempt.attempt_id = $1 AND attempt.expires_at > clock_timestamp()`,
    [attemptId],
  );
  return recorded && { ...repeat, id: recorded.id, submittedAt: recorded.submitted_at };
}

function lampLookup(client: PoolClient): LightPointRepository {
  return {
    async findLamp(id) {
      const {
        rows: [row],
      } = await client.query<{ inventory_number: string; latitude: string; longitude: string }>(
        `SELECT inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude
           FROM light_points WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return row
        ? { inventoryNumber: row.inventory_number, latitude: Number(row.latitude), longitude: Number(row.longitude) }
        : null;
    },
  };
}

async function readDatabaseTime(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ now: string }>(
    `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', ${UTC_TIMESTAMP}) AS now`,
  );
  const now = rows[0]?.now;
  if (!now || Number.isNaN(new Date(now).getTime())) throw new Error('Database submission timestamp unavailable.');
  return now;
}

/** The time, the lamp, the fault type and the automatic notes: all that is kept of a report. */
async function insertReport(
  client: PoolClient,
  report: {
    submittedAt: string;
    lamp: ResolvedReportLamp;
    faultTypeCode?: string;
    automaticNotes: string[];
    attemptId?: string;
  },
): Promise<{ id: string; submittedAt: string }> {
  const {
    rows: [inserted],
  } = await client.query<{ id: string; submitted_at: string }>(
    `INSERT INTO fault_report_history
       (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom, automatic_notes)
     VALUES ($1, 2, $2, 'light-point', $3,
             ST_SetSRID(ST_MakePoint($5::double precision, $4::double precision), 4326), $6::text[])
     RETURNING id::text, to_char(submitted_at AT TIME ZONE 'UTC', ${UTC_TIMESTAMP}) AS submitted_at`,
    [
      report.submittedAt,
      report.faultTypeCode ?? null,
      report.lamp.lightPointId,
      report.lamp.latitude,
      report.lamp.longitude,
      report.automaticNotes,
    ],
  );
  if (report.attemptId) {
    await client.query('INSERT INTO report_submission_attempts (attempt_id, history_id) VALUES ($1, $2)', [
      report.attemptId,
      inserted.id,
    ]);
  }
  return { id: inserted.id, submittedAt: inserted.submitted_at };
}

async function processSubmission(
  client: PoolClient,
  input: FaultHistorySubmissionInput,
  { pool, classifyArea, authorize, deliver }: RecordContext,
): Promise<FaultHistoryRecordResult> {
  // PostgreSQL accepts a UUID in any case; the lock key needs one spelling.
  const attemptId = input.submissionAttemptId?.toLowerCase();
  let earlier: EarlierDelivery | undefined;
  if (attemptId) {
    // Repeats of one report wait for each other, also when the first answer got lost on its way.
    await client.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [ATTEMPT_LOCK, attemptId]);
    earlier = await findEarlierDelivery(client, attemptId);
    const answer = await answerRepeat(client, attemptId, earlier, deliver !== undefined);
    if (answer) return answer;
    await client.query(
      'DELETE FROM report_submission_attempts WHERE attempt_id = $1 AND expires_at <= clock_timestamp()',
      [attemptId],
    );
  }

  // A lamp deleted since the resident selected it is a 404 here: nothing is inserted.
  const lamp = await resolveReportLamp(earlier?.light_point_id ?? input.lightPointId, lampLookup(client), classifyArea);
  // A repeat of a recorded report was authorized the first time.
  const recordedId = earlier?.history_id ?? undefined;
  if (!recordedId && authorize && !(await authorize(client))) throw new NothingRecorded({ authorized: false });

  const submittedAt = await readDatabaseTime(client);
  const automaticNotes = buildAutomaticFaultNotes(
    await countPreviousReports(client, lamp.lightPointId, submittedAt),
    new Date(submittedAt),
    { kind: 'light-point', lightPointId: lamp.lightPointId, inventoryNumber: lamp.inventoryNumber },
  );
  const { faultTypeCode } = input;
  const deliveryCode = deliver && (earlier?.code ?? createDeliveryCode());
  const operatorPayload: OperatorReportPayload = {
    serviceCode: 2,
    ...(faultTypeCode ? { faultTypeCode } : {}),
    lamp,
    additionalInfo: buildOperatorAdditionalInfo(input.detailDescription, automaticNotes),
    ...(deliveryCode ? { deliveryCode } : {}),
  };
  const inserted = recordedId
    ? undefined
    : await insertReport(client, { submittedAt, lamp, faultTypeCode, automaticNotes, attemptId });
  const historyId = recordedId ?? inserted!.id;

  const deliveryId = attemptId ?? randomUUID();
  let delivery: 'sent' | 'unconfirmed' | undefined;
  if (deliver && deliveryCode) {
    await noteDeliveryStarted(pool, {
      id: deliveryId,
      code: deliveryCode,
      lightPointId: lamp.lightPointId,
      faultTypeCode,
    });
    const outcome = await deliver(operatorPayload);
    if (outcome === 'refused') {
      await noteDeliveryRefused(pool, deliveryId, earlier);
      throw new NothingRecorded({ authorized: true, undelivered: true });
    }
    delivery = outcome === 'accepted' ? 'sent' : 'unconfirmed';
  }
  if (delivery || earlier) await noteDeliveryResult(client, deliveryId, historyId, delivery ?? 'unconfirmed');

  return {
    authorized: true,
    id: historyId,
    ...(attemptId ? { receiptId: attemptId } : {}),
    submittedAt: inserted?.submittedAt,
    automaticNotes,
    operatorPayload,
    ...(delivery ? { delivery } : {}),
    ...(delivery === 'unconfirmed' ? { retryAfterSeconds: DELIVERY_RETRY_SECONDS } : {}),
  };
}

/**
 * Records one report and, when `deliver` is given, sends it to the city in the same transaction.
 * A report the city refuses or that is not authorized leaves nothing behind.
 */
export async function recordSubmission(
  input: FaultHistorySubmissionInput,
  context: RecordContext,
): Promise<FaultHistoryRecordResult> {
  validateSubmission(input);
  try {
    return await inTransaction(context.pool, (client) => processSubmission(client, input, context));
  } catch (error) {
    if (error instanceof NothingRecorded) return error.result;
    throw error;
  }
}
