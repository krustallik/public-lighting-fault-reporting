import type { ReportFormLocale } from '@/i18n/reportFormLocale';

export interface ReportResultState {
  success: boolean;
  alreadyRecorded?: boolean;
  /** `repeat`: forwarding is on, but this attempt was already received earlier and was not sent again. */
  forwarded?: 'sent' | 'repeat';
  errorCode?: string;
  /** The filled form of a report that was not sent. */
  returnTo?: string;
  attachmentCleanup?: 'retryable' | 'manual';
  locale?: ReportFormLocale;
}
