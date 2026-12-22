import { removeOtherAttachments, removeReportAttachments } from './attachmentStore';
import { isDraftId } from './draftId';
import { draftHasAttachments, listDraftIds, readReportDraft, storedIds } from './draftStore';
import { removeOrphanedVerifications, removeReportVerification } from './verificationStore';

const MARKER_PREFIX = 'plfr:public-report-attachment-cleanup:v1:';
const markerOf = (id: string) => `${MARKER_PREFIX}${id}`;

/** Remembers that attachments of a finished report still have to be removed. */
export function markReportAttachmentCleanupPending(id: string | null): boolean {
  if (!isDraftId(id)) return false;
  try {
    window.localStorage.setItem(markerOf(id), '1');
    return true;
  } catch {
    return false;
  }
}

export function clearReportAttachmentCleanupPending(id: string | null): void {
  if (!isDraftId(id)) return;
  try {
    window.localStorage.removeItem(markerOf(id));
  } catch {
    // The next visit tries again.
  }
}

export async function retryPendingReportAttachmentCleanup(
  removeAttachments: (id: string) => Promise<void> = removeReportAttachments,
): Promise<void> {
  let ids: string[];
  try {
    ids = storedIds(window.localStorage, MARKER_PREFIX);
  } catch {
    return;
  }
  for (const id of ids) {
    try {
      await removeAttachments(id);
      clearReportAttachmentCleanupPending(id);
    } catch {
      // The marker stays, so the next visit tries again.
    }
  }
}

/** Runs at every visit: removes drafts older than 30 days together with everything that belonged to them. */
export async function cleanupExpiredReportDraftData(now = Date.now()): Promise<void> {
  const currentDrafts = new Set<string>();
  try {
    for (const id of listDraftIds()) {
      // Reading a draft that is out of date also removes it.
      if (readReportDraft(id, now)) currentDrafts.add(id);
      else removeReportVerification(id);
    }
  } catch {
    // Without the drafts nobody can tell which attachments are still needed, so all of them stay.
    return;
  }
  removeOrphanedVerifications(currentDrafts, now);

  if (typeof indexedDB === 'undefined') return;
  await retryPendingReportAttachmentCleanup();
  // Asked again for each record: a draft may have been created since the list above was read.
  await removeOtherAttachments(draftHasAttachments);
}
