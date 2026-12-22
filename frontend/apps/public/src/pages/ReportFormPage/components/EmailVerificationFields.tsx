import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { EmailVerification } from '../hooks/useEmailVerification';
import actions from '../actions.module.css';
import styles from '../fields.module.css';

interface EmailVerificationFieldsProps {
  verification: EmailVerification;
  messages: ReportFormMessages;
}

export function EmailVerificationFields({ verification, messages: { form: t } }: EmailVerificationFieldsProps) {
  return (
    <fieldset className={styles.fieldset} aria-describedby="email-verification-hint">
      <legend>{t.emailVerificationLegend}</legend>
      <p className={styles.hint} id="email-verification-hint">
        {t.emailVerificationHint}
      </p>
      {verification.verified ? (
        <p className={styles.status} role="status">
          {t.emailVerificationVerified}
        </p>
      ) : (
        <CodeEntry verification={verification} t={t} />
      )}
    </fieldset>
  );
}

function CodeEntry({ verification, t }: { verification: EmailVerification; t: ReportFormMessages['form'] }) {
  const { codeSent, expired, code, busy, error, retryAfter } = verification;
  const idle = busy === 'idle';
  return (
    <>
      {expired && (
        <p className={styles.error} role="alert">
          {t.emailVerificationExpired}
        </p>
      )}
      {codeSent && (
        <>
          <div className={styles.field}>
            <label htmlFor="email-verification-code">{t.emailVerificationCodeLabel}</label>
            <input
              id="email-verification-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'email-verification-error' : undefined}
              onChange={(event) => verification.changeCode(event.currentTarget.value)}
            />
          </div>
          <p className={styles.status} role="status">
            {t.emailVerificationSent}
          </p>
        </>
      )}
      <div className={styles.verificationActions}>
        {codeSent && (
          <button
            type="button"
            className={actions.buttonSecondary}
            onClick={() => void verification.verifyCode()}
            disabled={!idle || code.length !== 6}
          >
            {busy === 'verifying' ? t.submitting : t.emailVerificationVerify}
          </button>
        )}
        <button
          type="button"
          className={actions.buttonSecondary}
          onClick={() => void verification.requestCode()}
          disabled={!idle || retryAfter > 0 || !verification.hasEmail}
        >
          {codeSent ? t.emailVerificationResend : busy === 'requesting' ? t.submitting : t.emailVerificationSend}
        </button>
      </div>
      {retryAfter > 0 && (
        <p className={styles.hint} role="timer" aria-live="off">
          {(codeSent || expired ? t.emailVerificationResendCountdown : t.emailVerificationRequestCountdown)(retryAfter)}
        </p>
      )}
      {error && (
        <p className={styles.error} id="email-verification-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
