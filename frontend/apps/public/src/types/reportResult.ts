import type { ReportFormLocale } from '@/i18n/reportFormLocale';

export interface ReportResultState {
  success: boolean;
  status?: 'local_test_received' | 'locally_recorded';
  alreadyRecorded?: boolean;
  /** `repeat`: forwarding is on, but this attempt was already received earlier and was not sent again. */
  forwarded?: 'sent' | 'repeat';
  errorCode?: string;
  message?: string;
  attachmentCleanup?: 'retryable' | 'manual';
  locale?: ReportFormLocale;
}
