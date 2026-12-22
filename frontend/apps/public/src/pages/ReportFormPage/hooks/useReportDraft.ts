import { useCallback, useEffect, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import type { ReportFormValues } from '@/schemas/reportSchema';
import { saveReportDraft, type StoredReportDraft } from '@/utils/reportDraftStorage';
import type { PendingSubmission } from './usePendingSubmission';

export type ReportStep = StoredReportDraft['step'];

interface DraftChanges {
  step?: ReportStep;
  attachmentCount?: number;
  pending?: PendingSubmission | null;
}

interface ReportDraftOptions {
  draftId: string;
  lightPointId: number;
  storedDraft: StoredReportDraft | null;
  form: UseFormReturn<ReportFormValues>;
  step: ReportStep;
  pending: PendingSubmission | null;
}

/** Keeps the unfinished report in this browser and its id with the current step in the address. */
export function useReportDraft({ draftId, lightPointId, storedDraft, form, step, pending }: ReportDraftOptions) {
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const { getValues, watch } = form;
  const [attachmentCount, setAttachmentCount] = useState(storedDraft?.attachmentCount ?? 0);
  const [storageFailed, setStorageFailed] = useState(false);

  const save = useCallback(
    (changes: DraftChanges = {}): boolean => {
      const draft = { step, attachmentCount, pending, ...changes };
      const saved = saveReportDraft(draftId, {
        target: { kind: 'light-point', lightPointId },
        formValues: getValues(),
        step: draft.step,
        attachmentCount: draft.attachmentCount,
        submissionPending: draft.pending !== null,
        submissionPendingSince: draft.pending?.since ?? null,
        submissionRetryBlocked: draft.pending?.retryBlocked ?? false,
        submissionRetryNotBefore: draft.pending?.retryNotBefore ?? null,
        preparedSubmission: draft.pending?.prepared ?? null,
      });
      setStorageFailed(!saved);
      return saved;
    },
    [draftId, lightPointId, getValues, step, attachmentCount, pending],
  );

  const currentValues = JSON.stringify(watch());
  useEffect(() => {
    save();
  }, [save, currentValues]);

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get('draft') === draftId && params.get('step') === String(step)) return;
    params.set('draft', draftId);
    params.set('step', String(step));
    void navigate({ pathname, search: `?${params.toString()}` }, { replace: true, state });
  }, [draftId, step, pathname, search, state, navigate]);

  return { draftId, save, setAttachmentCount, storageFailed };
}

export type ReportDraft = ReturnType<typeof useReportDraft>;
