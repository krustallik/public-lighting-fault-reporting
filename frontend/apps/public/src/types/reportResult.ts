import type { ReportFormLocale } from '@/i18n/reportFormLocale';

export interface ReportResultState {
  success: boolean;
  status?: 'local_test_received' | 'locally_recorded';
  alreadyRecorded?: boolean;
  errorCode?: string;
  message?: string;
  attachmentCleanup?: 'retryable' | 'manual';
  locale?: ReportFormLocale;
}
