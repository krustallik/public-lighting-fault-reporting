import {
  clearReportAttachmentCleanupPending,
  markReportAttachmentCleanupPending,
  removeReportAttachments,
  removeReportDraft,
  removeReportVerification,
} from '@/utils/reportDraftStorage';
import { inAttachmentQueue } from './attachmentQueue';

/** What the resident is told when the browser did not remove the attachments. */
type AttachmentCleanup = 'retryable' | 'manual' | undefined;

/** Removes everything this browser kept about a report that has been settled. */
export async function discardReport(draftId: string): Promise<AttachmentCleanup> {
  const cleanupMarked = markReportAttachmentCleanupPending(draftId);
  let attachmentsRemoved = true;
  try {
    await removeReportAttachments(draftId);
    clearReportAttachmentCleanupPending(draftId);
  } catch {
    attachmentsRemoved = false;
  }
  const draftRemoved = removeReportDraft(draftId);
  removeReportVerification(draftId);
  if (attachmentsRemoved) return undefined;
  return cleanupMarked || draftRemoved ? 'retryable' : 'manual';
}

/** Removes a draft that was left for another one. */
export function forgetReport(draftId: string): void {
  removeReportDraft(draftId);
  removeReportVerification(draftId);
  inAttachmentQueue(async () => {
    // Attachments that were still being saved have written the draft once more.
    removeReportDraft(draftId);
    await removeReportAttachments(draftId);
  }).catch(() => undefined);
}
