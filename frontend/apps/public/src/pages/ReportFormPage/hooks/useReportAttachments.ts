import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { createReportFilesSchema } from '@/schemas/reportSchema';
import { readReportAttachments, saveReportAttachments, type StoredReportDraft } from '@/utils/reportDraftStorage';
import { inAttachmentQueue } from '../attachmentQueue';
import type { ReportDraft } from './useReportDraft';

export const fileKey = ({ name, size, lastModified }: File) => `${name}-${size}-${lastModified}`;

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

  const problemOf = (selected: File[]): string | null => schema.safeParse(selected).error?.issues[0]?.message ?? null;

  const show = (problem: string | null) => {
    setError(problem);
    if (problem) focusField('files');
  };

  /** Adds to the files chosen before, because a phone camera gives one at a time. A wrong file is left out alone. */
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    let accepted = files;
    let problem: string | null = null;
    for (const file of Array.from(event.target.files ?? [])) {
      if (accepted.some((other) => fileKey(other) === fileKey(file))) continue;
      const refused = problemOf([...accepted, file]);
      if (refused) problem ??= refused;
      else accepted = [...accepted, file];
    }
    // The same file may be chosen again after it was removed.
    event.target.value = '';
    show(problem);
    keep(accepted);
  };

  const remove = (file: File) => {
    setError(null);
    focusField('files');
    keep(files.filter((other) => other !== file));
  };

  const isValid = (): boolean => {
    const problem = problemOf(files);
    show(problem);
    return problem === null;
  };

  return {
    files,
    choose,
    remove,
    isValid,
    clearError: () => setError(null),
    restoring: activity === 'restoring',
    saving: activity === 'saving',
    complete: activity === 'idle' && !restoreFailed,
    saveFailed,
    error: error ?? (restoreFailed ? messages.form.attachmentsRestoreFailed : null),
  };
}

export type ReportAttachments = ReturnType<typeof useReportAttachments>;
