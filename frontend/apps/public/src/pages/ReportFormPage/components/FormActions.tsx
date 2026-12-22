import { ReportFormLocaleSwitch } from '@/components/ReportFormLocaleSwitch/ReportFormLocaleSwitch';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { EmailVerification } from '../hooks/useEmailVerification';
import type { PendingSubmissionState } from '../hooks/usePendingSubmission';
import type { ReportStep } from '../hooks/useReportDraft';
import styles from '../actions.module.css';

interface FormActionsProps {
  messages: ReportFormMessages;
  step: ReportStep;
  submitting: boolean;
  /** The consent is given and the attachments are loaded. */
  complete: boolean;
  verification: EmailVerification;
  submission: PendingSubmissionState;
  onBack: () => void;
  onNext: () => void;
  onReview: () => void;
  onConfirmed: () => void;
}

export function FormActions(props: FormActionsProps) {
  const {
    messages: { form: t },
    step,
    submitting,
    submission,
    onBack,
  } = props;
  const locked = submission.pending !== null;
  return (
    <div className={styles.footer} data-testid="report-form-footer">
      {!locked && <ReportFormLocaleSwitch compact />}
      <div className={styles.actions}>
        {step !== 1 && (
          <button type="button" className={styles.buttonSecondary} onClick={onBack} disabled={submitting || locked}>
            {t.back}
          </button>
        )}
        {step === 1 && (
          <button type="button" className={styles.button} onClick={props.onNext}>
            {t.next}
          </button>
        )}
        {locked ? <RepeatButtons {...props} /> : <ForwardButton {...props} />}
      </div>
    </div>
  );
}

/**
 * Leads from the contact step to the summary, and from the summary to the server.
 * The keys keep the two buttons apart. With one DOM button for both, its type would change to `submit`
 * during the click that opens the summary, and the browser would send the report without showing it.
 */
function ForwardButton({
  messages: { form: t },
  step,
  submitting,
  complete,
  verification,
  onReview,
}: FormActionsProps) {
  if (step === 2 && verification.enabled && verification.verified) {
    return (
      <button
        key="review"
        type="button"
        className={styles.button}
        onClick={onReview}
        disabled={submitting || verification.busy !== 'idle'}
      >
        {t.emailVerificationContinue}
      </button>
    );
  }
  if (step === 2 && verification.enabled === false) {
    return (
      <button key="contact-submit" type="submit" className={styles.button} disabled={submitting || !complete}>
        {submitting ? t.submitting : t.emailVerificationContinue}
      </button>
    );
  }
  if (step === 3 && verification.enabled) {
    return (
      <button
        key="send"
        type="submit"
        className={styles.button}
        disabled={submitting || !complete || !verification.verified}
      >
        {submitting ? t.submitting : t.submit}
      </button>
    );
  }
  return null;
}

function formatWait(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function RepeatButtons({ messages: { form: t }, submitting, complete, submission, onConfirmed }: FormActionsProps) {
  const { awaitingCity, waitSeconds, repeatUnavailable } = submission;
  const label =
    waitSeconds > 0
      ? t.unconfirmedRetryIn(formatWait(waitSeconds))
      : awaitingCity
        ? t.unconfirmedRetry
        : t.retrySubmission;
  return (
    <>
      {awaitingCity && (
        <button type="button" className={styles.buttonSecondary} onClick={onConfirmed} disabled={submitting}>
          {t.unconfirmedArrived}
        </button>
      )}
      <button
        type="submit"
        className={styles.button}
        disabled={submitting || waitSeconds > 0 || repeatUnavailable || !complete}
      >
        {submitting ? t.submitting : label}
      </button>
    </>
  );
}
