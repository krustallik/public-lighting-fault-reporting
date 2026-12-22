import type { PoolClient } from 'pg';
import type { ResolvedReportLamp } from '../../domain/reportTarget.js';
import type { DeliveryOutcome } from '../../integrations/ausemio/ausemioSubmitter.js';

export interface FaultHistorySubmissionInput {
  submissionAttemptId?: string;
  /** The selected inventory lamp. Its coordinates and number are read from PostgreSQL, never from the client. */
  lightPointId: number;
  detailDescription?: string;
  faultTypeCode?: string;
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

/** Checks, in the transaction of the report, that it may be recorded (the e-mail is verified). */
export type AuthorizeSubmission = (client: PoolClient) => Promise<boolean>;

/**
 * Sends the report to the city. A trace is stored before the call. When refused, nothing stays recorded;
 * without a clear answer the report is recorded as unconfirmed and is not sent again for a while.
 */
export type DeliverReport = (payload: OperatorReportPayload) => Promise<DeliveryOutcome>;

export interface FaultHistoryStore {
  recordSubmission(
    input: FaultHistorySubmissionInput,
    authorize?: AuthorizeSubmission,
    deliver?: DeliverReport,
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
