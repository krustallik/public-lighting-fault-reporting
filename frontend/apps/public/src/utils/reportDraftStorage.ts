/** What the browser keeps about an unfinished report: the draft, the e-mail verification and the attachments. */
export { createReportDraftId, getReportDraftId, getReportDraftStep } from './reportDraft/draftId';
export {
  REPORT_SUBMISSION_RECEIPT_TTL_MS,
  type PreparedReportSubmission,
  type StoredReportDraft,
} from './reportDraft/draftParser';
export { readReportDraft, removeReportDraft, saveReportDraft } from './reportDraft/draftStore';
export {
  readPhoneVerification,
  readReportVerification,
  removeReportVerification,
  savePhoneVerification,
  saveReportVerification,
  type StoredPhoneVerification,
  type StoredReportVerification,
} from './reportDraft/verificationStore';
export { readReportAttachments, removeReportAttachments, saveReportAttachments } from './reportDraft/attachmentStore';
export {
  cleanupExpiredReportDraftData,
  clearReportAttachmentCleanupPending,
  markReportAttachmentCleanupPending,
  retryPendingReportAttachmentCleanup,
} from './reportDraft/cleanup';
