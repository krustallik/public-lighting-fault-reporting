import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { PendingSubmissionState } from '../hooks/usePendingSubmission';
import fields from '../fields.module.css';
import styles from '../ReportForm.module.css';

interface PendingNoticeProps {
  submission: PendingSubmissionState;
  messages: ReportFormMessages;
  email: string;
}

/** What to do with a report whose arrival nobody has confirmed. */
export function PendingNotice({ submission, messages: { form: t }, email }: PendingNoticeProps) {
  const { pending, awaitingCity, waitSeconds, repeatUnavailable } = submission;
  if (!pending) return null;
  if (!awaitingCity) {
    return (
      <p className={fields.error} role="alert">
        {repeatUnavailable ? t.submissionRetryUnavailable : t.submissionRetryPending}
      </p>
    );
  }
  return (
    <section className={styles.awaitingCity} role="status">
      <h2>{t.unconfirmedTitle}</h2>
      <p>
        {(waitSeconds > 0 ? t.unconfirmedWaiting : t.unconfirmedRepeat)(pending.prepared?.formValues.email ?? email)}
      </p>
    </section>
  );
}
