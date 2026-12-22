import { isDraftId } from './draftId';
import { parseReportDraft, type StoredReportDraft } from './draftParser';

const KEY_PREFIX = 'plfr:public-report-draft:v1:';
const keyOf = (id: string) => `${KEY_PREFIX}${id}`;

type PendingFields =
  | 'submissionPending'
  | 'submissionPendingSince'
  | 'submissionRetryBlocked'
  | 'submissionRetryNotBefore'
  | 'preparedSubmission';
type ReportDraftInput = Omit<StoredReportDraft, 'updatedAt' | PendingFields> &
  Partial<Pick<StoredReportDraft, PendingFields>>;

export function readReportDraft(id: string | null, now = Date.now()): StoredReportDraft | null {
  if (!isDraftId(id)) return null;
  try {
    const serialized = window.localStorage.getItem(keyOf(id));
    if (!serialized) return null;
    const draft = parseReportDraft(JSON.parse(serialized), now);
    if (!draft) window.localStorage.removeItem(keyOf(id));
    return draft;
  } catch {
    return null;
  }
}

/** Saves the draft; what the caller does not say about a pending report is kept from the saved one. */
export function saveReportDraft(id: string | null, draft: ReportDraftInput, now = Date.now()): boolean {
  if (!isDraftId(id)) return false;
  try {
    const saved = readSavedFields(id);
    const pending = draft.submissionPending ?? false;
    window.localStorage.setItem(
      keyOf(id),
      JSON.stringify({
        ...draft,
        submissionPending: pending,
        submissionPendingSince: pending
          ? (draft.submissionPendingSince ?? (saved.submissionPending ? saved.submissionPendingSince : null) ?? now)
          : null,
        submissionRetryBlocked: draft.submissionRetryBlocked ?? saved.submissionRetryBlocked === true,
        submissionRetryNotBefore: pending
          ? (draft.submissionRetryNotBefore ?? saved.submissionRetryNotBefore ?? null)
          : null,
        preparedSubmission: pending ? (draft.preparedSubmission ?? saved.preparedSubmission ?? null) : null,
        updatedAt: now,
      }),
    );
    return true;
  } catch {
    // The storage is full or switched off.
    return false;
  }
}

function readSavedFields(id: string): Partial<StoredReportDraft> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(keyOf(id)) ?? 'null');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

export function removeReportDraft(id: string | null): boolean {
  if (!isDraftId(id)) return false;
  try {
    window.localStorage.removeItem(keyOf(id));
    return true;
  } catch {
    return false;
  }
}

/** Whether attachments still belong to a draft. When the storage cannot be read, they are kept. */
export function draftHasAttachments(id: string): boolean {
  try {
    const serialized = window.localStorage.getItem(keyOf(id));
    if (!serialized) return false;
    return (parseReportDraft(JSON.parse(serialized), Date.now())?.attachmentCount ?? 0) > 0;
  } catch {
    return true;
  }
}

/** Ids of all stored drafts, valid or not. */
export function listDraftIds(): string[] {
  return storedIds(window.localStorage, KEY_PREFIX);
}

export function storedIds(storage: Storage, prefix: string): string[] {
  return Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '')
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));
}
