import type { ReportFormLocale } from '@/i18n/reportFormLocale';
import type { ReportFormValues } from '@/schemas/reportSchema';
import { readReportTarget, type ReportTarget } from '../reportNavigationTarget';

const DAY_MS = 24 * 60 * 60 * 1000;
const REPORT_DRAFT_TTL_MS = 30 * DAY_MS;
const MAX_ATTACHMENTS = 20;
/** For this long the server recognises a repeated report by its id. */
export const REPORT_SUBMISSION_RECEIPT_TTL_MS = 30 * DAY_MS;

export interface StoredReportDraft {
  target: ReportTarget;
  formValues: ReportFormValues;
  step: 1 | 2 | 3;
  attachmentCount: number;
  submissionPending: boolean;
  submissionPendingSince: number | null;
  submissionRetryBlocked: boolean;
  /** Set while the city has not confirmed the report: the resident should wait for its e-mail until then. */
  submissionRetryNotBefore: number | null;
  preparedSubmission: PreparedReportSubmission | null;
  updatedAt: number;
}

export interface PreparedReportSubmission {
  formValues: ReportFormValues;
  locale: ReportFormLocale;
  /** The resident agreed to forwarding for exactly these values, so a repeat need not ask again. */
  forwardingConsent?: boolean;
}

type UnknownFields = Record<string, unknown>;

function asFields(value: unknown): UnknownFields | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownFields) : null;
}

function isTimestamp(value: unknown, now: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= now;
}

/**
 * Drafts saved by an older version also carried locality, a location block, address proof and
 * autofill bookkeeping. Those fields are simply not read: an old lamp draft still opens, and a
 * draft for a removed target kind (custom, device, manual) fails the target check and is dropped.
 */
function parseFormValues(value: unknown): ReportFormValues | null {
  const fields = asFields(value);
  if (!fields) return null;
  const { detailDescription, faultType, otherFaultText, phone, email, consent } = fields;
  if (
    typeof detailDescription !== 'string' ||
    typeof faultType !== 'string' ||
    typeof otherFaultText !== 'string' ||
    typeof phone !== 'string' ||
    typeof email !== 'string' ||
    typeof consent !== 'boolean'
  )
    return null;
  return { detailDescription, faultType, otherFaultText, phone, email, consent };
}

function parsePreparedSubmission(value: unknown): PreparedReportSubmission | null {
  const prepared = asFields(value);
  const formValues = parseFormValues(prepared?.formValues);
  const locale = prepared?.locale;
  if (!formValues || (locale !== 'sk' && locale !== 'en')) return null;
  return { formValues, locale, ...(prepared?.forwardingConsent === true ? { forwardingConsent: true } : {}) };
}

/** Everything about a report that was sent without a clear answer. Whatever cannot be trusted blocks the repeat. */
function parsePendingSubmission(draft: UnknownFields, now: number) {
  const submissionPending = draft.submissionPending === true;
  const preparedSubmission = parsePreparedSubmission(draft.preparedSubmission);
  const pendingSince = isTimestamp(draft.submissionPendingSince, now) ? draft.submissionPendingSince : null;
  const repeatIsUnsafe =
    pendingSince === null || now >= pendingSince + REPORT_SUBMISSION_RECEIPT_TTL_MS || !preparedSubmission;
  const notBefore = draft.submissionRetryNotBefore;
  return {
    submissionPending,
    submissionPendingSince: submissionPending ? pendingSince : null,
    submissionRetryBlocked: draft.submissionRetryBlocked === true || (submissionPending && repeatIsUnsafe),
    submissionRetryNotBefore: submissionPending && Number.isSafeInteger(notBefore) ? (notBefore as number) : null,
    preparedSubmission,
  };
}

/** Reads a draft from the browser storage, where anybody may have changed it. Returns `null` for an unusable one. */
export function parseReportDraft(value: unknown, now: number): StoredReportDraft | null {
  const draft = asFields(value);
  if (!draft) return null;
  const target = readReportTarget({ reportTarget: draft.target });
  const formValues = parseFormValues(draft.formValues);
  const { step, attachmentCount, submissionPending, updatedAt } = draft;
  if (!target || !formValues) return null;
  if (step !== 1 && step !== 2 && step !== 3) return null;
  if (!isTimestamp(updatedAt, now) || now - updatedAt > REPORT_DRAFT_TTL_MS) return null;
  if (
    typeof attachmentCount !== 'number' ||
    !Number.isSafeInteger(attachmentCount) ||
    attachmentCount < 0 ||
    attachmentCount > MAX_ATTACHMENTS
  )
    return null;
  if (submissionPending !== undefined && typeof submissionPending !== 'boolean') return null;

  return { target, formValues, step, attachmentCount, ...parsePendingSubmission(draft, now), updatedAt };
}
