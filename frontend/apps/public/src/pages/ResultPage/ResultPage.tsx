import { Link, useLocation } from 'react-router-dom';
import type { ReportResultState } from '@/types/reportResult';
import { useReportFormLocale } from '@/context/ReportFormLocaleContext';
import { getForwardedResultMessages, type ReportFailureReason } from '@/i18n/reportFormMessages';
import styles from './ResultPage.module.css';

const FAILURE_REASONS: Record<string, ReportFailureReason> = {
  REPORT_CONNECTION_FAILED: 'connection',
  REPORT_RATE_LIMITED: 'tooMany',
  REPORT_TOO_LARGE: 'tooLarge',
  REPORT_FILE_TYPE: 'fileType',
  REPORT_INVALID_LAMP: 'lampGone',
  REPORT_INVALID: 'refused',
};

export function ResultPage() {
  const location = useLocation();
  const state = (location.state as ReportResultState | null) ?? null;
  const { locale, messages } = useReportFormLocale();
  const t = state?.forwarded ? getForwardedResultMessages(locale, state.forwarded) : messages.result;

  if (!state) {
    return (
      <section className={styles.section}>
        <h1 className={styles.heading}>{t.fallbackTitle}</h1>
        <p className={styles.fallback}>{t.fallbackEmpty}</p>
        <p className={styles.fallbackHint}>{t.fallbackHint}</p>
        <div className={styles.actions}>
          <Link to="/map">{t.backToMap}</Link>
        </div>
      </section>
    );
  }

  const failureReason = FAILURE_REASONS[state.errorCode ?? ''] ?? 'server';
  const resultClass = state.success ? styles.success : styles.failure;

  return (
    <section className={styles.section}>
      <h1 className={`${styles.heading} ${resultClass}`}>{state.success ? t.successTitle : t.failureTitle}</h1>

      {state.success && (
        <>
          <p className={styles.statusBadge} aria-label={t.statusAccessibleLabel}>
            {t.statusBadge}
          </p>
          <p className={styles.message}>{state.alreadyRecorded ? t.alreadyRecordedMessage : t.successMessage}</p>
          {state.attachmentCleanup && (
            <p className={styles.warning} role="alert">
              {state.attachmentCleanup === 'retryable'
                ? t.attachmentCleanupRetryNotice
                : t.attachmentCleanupManualNotice}
            </p>
          )}
          <ul className={styles.metaList}>
            <li className={styles.metaItem}>
              <span className={styles.metaLabel}>{t.statusLabel}</span>
              {t.statusText}
            </li>
          </ul>
          <p className={styles.explanation}>{t.explanation}</p>
        </>
      )}

      {!state.success && (
        <p className={styles.explanation} role="alert">
          {t.failureReasons[failureReason]}
        </p>
      )}

      <div className={styles.actions}>
        {!state.success && state.returnTo && failureReason !== 'lampGone' && (
          <Link to={state.returnTo}>{t.returnToReport}</Link>
        )}
        <Link to="/map">{t.backToMap}</Link>
        {state.success && <Link to="/map">{t.newReport}</Link>}
      </div>
    </section>
  );
}
