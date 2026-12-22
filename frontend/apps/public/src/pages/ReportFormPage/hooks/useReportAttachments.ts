import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { createReportFilesSchema } from '@/schemas/reportSchema';
import { readReportAttachments, saveReportAttachments, type StoredReportDraft } from '@/utils/reportDraftStorage';
import { inAttachmentQueue } from '../attachmentQueue';
import type { ReportDraft } from './useReportDraft';

interface ReportAttachmentsOptions {
  draft: ReportDraft;
  storedDraft: StoredReportDraft | null;
  messages: ReportFormMessages;
  focusField: (field: string) => void;
}

/** The chosen files, kept in the browser so that a reload does not lose them. */
export function useReportAttachments({ draft, storedDraft, messages, focusField }: ReportAttachmentsOptions) {
  const { draftId, save, setAttachmentCount } = draft;
  const storedCount = storedDraft?.attachmentCount ?? 0;
  const [files, setFiles] = useState<File[]>([]);
  const [activity, setActivity] = useState<'idle' | 'restoring' | 'saving'>(storedCount > 0 ? 'restoring' : 'idle');
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const schema = useMemo(() => createReportFilesSchema(messages), [messages]);

  useEffect(() => {
    if (storedCount === 0) return;
    let cancelled = false;
    void inAttachmentQueue(() => readReportAttachments(draftId))
      .catch((): File[] => [])
      .then((restored) => {
        if (cancelled) return;
        setFiles(restored);
        setRestoreFailed(restored.length !== storedCount);
        setActivity('idle');
      });
    return () => {
      cancelled = true;
    };
  }, [draftId, storedCount]);

  const keep = (selected: File[]) => {
    setFiles(selected);
    setRestoreFailed(false);
    setSaveFailed(false);
    setActivity('saving');
    void inAttachmentQueue(async () => {
      await saveReportAttachments(draftId, selected);
      save({ attachmentCount: selected.length });
    })
      .catch(() => setSaveFailed(true))
      .finally(() => {
        setAttachmentCount(selected.length);
        setActivity('idle');
      });
  };

  /** Shows what is wrong with the files; `null` when nothing is. */
  const accept = (selected: File[]): File[] | null => {
    const checked = schema.safeParse(selected);
    if (checked.success) {
      setError(null);
      return checked.data;
    }
    setError(checked.error.issues[0]?.message ?? messages.validation.invalidFile);
    focusField('files');
    return null;
  };

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const accepted = accept(Array.from(event.target.files ?? []));
    if (!accepted) event.target.value = '';
    keep(accepted ?? []);
  };

  return {
    files,
    choose,
    isValid: () => accept(files) !== null,
    clearError: () => setError(null),
    ready: activity === 'idle',
    saving: activity === 'saving',
    complete: activity === 'idle' && !restoreFailed,
    saveFailed,
    error: error ?? (restoreFailed ? messages.form.attachmentsRestoreFailed : null),
  };
}

export type ReportAttachments = ReturnType<typeof useReportAttachments>;
