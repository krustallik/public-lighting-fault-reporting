import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { PhoneVerification } from '../hooks/usePhoneVerification';
import actions from '../actions.module.css';
import styles from '../fields.module.css';

interface PhoneVerificationFieldsProps {
  verification: PhoneVerification;
  messages: ReportFormMessages;
}

export function PhoneVerificationFields({ verification, messages: { form: t } }: PhoneVerificationFieldsProps) {
  return (
    <fieldset className={styles.fieldset} aria-describedby="phone-verification-hint">
      <legend>{t.phoneVerificationLegend}</legend>
      <p className={styles.hint} id="phone-verification-hint">
        {t.phoneVerificationHint}
      </p>
      {verification.verified ? (
        <p className={styles.status} role="status">
          {t.phoneVerificationVerified}
        </p>
      ) : (
        <PhoneCodeEntry verification={verification} t={t} />
      )}
    </fieldset>
  );
}

function PhoneCodeEntry({ verification, t }: { verification: PhoneVerification; t: ReportFormMessages['form'] }) {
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
            <label htmlFor="phone-verification-code">{t.emailVerificationCodeLabel}</label>
            <input
              id="phone-verification-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'phone-verification-error' : undefined}
              onChange={(event) => verification.changeCode(event.currentTarget.value)}
            />
          </div>
          <p className={styles.status} role="status">
            {t.phoneVerificationSent}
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
            {busy === 'verifying' ? t.submitting : t.phoneVerificationVerify}
          </button>
        )}
        <button
          type="button"
          className={actions.buttonSecondary}
          onClick={() => void verification.requestCode()}
          disabled={!idle || retryAfter > 0 || !verification.hasPhone}
        >
          {codeSent ? t.emailVerificationResend : busy === 'requesting' ? t.submitting : t.phoneVerificationSend}
        </button>
      </div>
      {retryAfter > 0 && (
        <p className={styles.hint} role="timer" aria-live="off">
          {(codeSent || expired ? t.emailVerificationResendCountdown : t.emailVerificationRequestCountdown)(retryAfter)}
        </p>
      )}
      {error && (
        <p className={styles.error} id="phone-verification-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
