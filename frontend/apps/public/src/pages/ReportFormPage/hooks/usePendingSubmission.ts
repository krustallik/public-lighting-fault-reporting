import { useCallback, useState } from 'react';
import {
  REPORT_SUBMISSION_RECEIPT_TTL_MS,
  type PreparedReportSubmission,
  type StoredReportDraft,
} from '@/utils/reportDraftStorage';
import { secondsUntil, useClock } from './useClock';

/** A report that was sent, but nobody knows yet whether it arrived. Only the same report may be sent again. */
export interface PendingSubmission {
  since: number | null;
  prepared: PreparedReportSubmission | null;
  /** Set while the city has not confirmed the report: until then the resident waits for its e-mail. */
  retryNotBefore: number | null;
  retryBlocked: boolean;
}

function restorePending(draft: StoredReportDraft | null): PendingSubmission | null {
  if (!draft?.submissionPending) return null;
  return {
    since: draft.submissionPendingSince,
    prepared: draft.preparedSubmission,
    retryNotBefore: draft.submissionRetryNotBefore,
    retryBlocked: draft.submissionRetryBlocked,
  };
}

/** The server recognises a repeated report only for a limited time; later it could be recorded twice. */
function cannotBeRepeated({ since, retryBlocked }: PendingSubmission, now: number): boolean {
  return retryBlocked || since === null || now < since || now >= since + REPORT_SUBMISSION_RECEIPT_TTL_MS;
}

export function mayRepeatNow(pending: PendingSubmission): boolean {
  const now = Date.now();
  return !cannotBeRepeated(pending, now) && (pending.retryNotBefore === null || now >= pending.retryNotBefore);
}

export function usePendingSubmission(storedDraft: StoredReportDraft | null) {
  const [pending, setPending] = useState(() => restorePending(storedDraft));
  const awaitingCity = pending !== null && pending.retryNotBefore !== null;
  const { now, refresh } = useClock(pending === null ? null : awaitingCity ? 1000 : 60_000);

  const changePending = useCallback(
    (next: PendingSubmission | null) => {
      refresh();
      setPending(next);
    },
    [refresh],
  );

  return {
    pending,
    changePending,
    refreshClock: refresh,
    awaitingCity,
    waitSeconds: pending?.retryNotBefore ? secondsUntil(pending.retryNotBefore, now) : 0,
    repeatUnavailable: pending !== null && cannotBeRepeated(pending, now),
  };
}

export type PendingSubmissionState = ReturnType<typeof usePendingSubmission>;
