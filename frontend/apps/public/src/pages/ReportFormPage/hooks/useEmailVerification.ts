import { useEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { ReportFormLocale } from '@/i18n/reportFormLocale';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { ReportFormValues } from '@/schemas/reportSchema';
import { api, EmailVerificationApiError } from '@/services/api';
import {
  readReportVerification,
  saveReportVerification,
  type StoredReportVerification,
} from '@/utils/reportDraftStorage';
import { endsVerification, verificationErrorMessage } from '../verificationErrors';
import { secondsUntil, useClock } from './useClock';

type Verification = Omit<StoredReportVerification, 'retryAt'>;

const normalize = (email: string) => email.trim().toLowerCase();

interface EmailVerificationOptions {
  draftId: string;
  form: UseFormReturn<ReportFormValues>;
  locale: ReportFormLocale;
  messages: ReportFormMessages;
  onVerified: () => void;
  onLost: () => void;
}

/** Proof that the e-mail belongs to the resident: a code sent to it, exchanged for a token for the report. */
export function useEmailVerification({
  draftId,
  form,
  locale,
  messages,
  onVerified,
  onLost,
}: EmailVerificationOptions) {
  const { getValues, trigger, watch } = form;
  const currentEmail = normalize(watch('email'));
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [restored] = useState(() => {
    const stored = readReportVerification(draftId);
    return stored?.email === currentEmail ? stored : null;
  });
  const [verification, setVerification] = useState<Verification | null>(restored);
  const [retryAt, setRetryAt] = useState(restored?.retryAt ?? null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'idle' | 'requesting' | 'verifying'>('idle');
  const [error, setError] = useState<string | null>(null);
  /** An answer to anything but the latest request is ignored. */
  const latestRequest = useRef(0);
  const { now, refresh } = useClock(verification || retryAt !== null ? 1000 : null);

  const expired = verification !== null && verification.expiresAt <= now;
  const retryAfter = retryAt === null ? 0 : secondsUntil(retryAt, now);
  const token = verification?.verificationToken ?? null;
  const verified = token !== null && !expired && verification?.email === currentEmail;

  useEffect(() => {
    let cancelled = false;
    api
      .getEmailVerificationStatus()
      .then((status) => {
        if (!cancelled) setEnabled(status.enabled);
      })
      .catch(() => {
        if (!cancelled) setStatusFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveReportVerification(
      draftId,
      verification && {
        intentId: verification.intentId,
        email: verification.email,
        expiresAt: verification.expiresAt,
        retryAt,
        verificationToken: verification.verificationToken,
      },
    );
  }, [draftId, verification, retryAt]);

  const reset = () => {
    latestRequest.current += 1;
    setVerification(null);
    setRetryAt(null);
    setCode('');
    setBusy('idle');
    setError(null);
  };

  const dropToken = () => {
    refresh();
    setVerification((current) => current && { ...current, verificationToken: null });
  };

  const expiredMessage = messages.form.emailVerificationExpired;
  useEffect(() => {
    if (!expired || !token) return;
    setVerification((current) => current && { ...current, verificationToken: null });
    setError(expiredMessage);
    onLost();
  }, [expired, token, expiredMessage, onLost]);

  /** Runs one request to the server; whatever arrives after a newer request or another e-mail is dropped. */
  const run = async (kind: 'requesting' | 'verifying', request: (email: string) => Promise<() => void>) => {
    const email = normalize(getValues('email'));
    const sequence = latestRequest.current + 1;
    latestRequest.current = sequence;
    setBusy(kind);
    setError(null);
    try {
      const applyResult = await request(email);
      if (latestRequest.current !== sequence || normalize(getValues('email')) !== email) return;
      refresh();
      applyResult();
    } catch (failure) {
      if (latestRequest.current !== sequence) return;
      if (failure instanceof EmailVerificationApiError) {
        if (endsVerification(kind, failure.code)) reset();
        else if (failure.retryAfterSeconds) {
          refresh();
          setRetryAt(Date.now() + failure.retryAfterSeconds * 1000);
        }
      }
      setError(verificationErrorMessage(failure, messages));
    } finally {
      if (latestRequest.current === sequence) setBusy('idle');
    }
  };

  const requestCode = async () => {
    if (enabled !== true || busy !== 'idle' || retryAfter > 0 || !(await trigger('email'))) return;
    const intentId = verification && !expired ? verification.intentId : undefined;
    await run('requesting', async (email) => {
      const result = await api.requestEmailVerificationCode(email, locale, intentId);
      return () => {
        const receivedAt = Date.now();
        setVerification({
          intentId: result.intentId,
          email,
          expiresAt: receivedAt + result.expiresInSeconds * 1000,
          verificationToken: null,
        });
        setRetryAt(result.retryAfterSeconds > 0 ? receivedAt + result.retryAfterSeconds * 1000 : null);
        setCode('');
      };
    });
  };

  const verifyCode = async () => {
    if (enabled !== true || !verification || busy !== 'idle') return;
    if (!/^\d{6}$/.test(code)) {
      setError(messages.form.emailVerificationCodeInvalid);
      return;
    }
    const { intentId } = verification;
    await run('verifying', async (email) => {
      const result = await api.verifyEmailCode(intentId, email, code);
      return () => {
        setVerification({
          intentId,
          email,
          expiresAt: Date.now() + result.expiresInSeconds * 1000,
          verificationToken: result.verificationToken,
        });
        onVerified();
      };
    });
  };

  return {
    enabled,
    statusFailed,
    /** A code was sent and can still be entered. */
    codeSent: verification !== null && !expired,
    expired,
    verified,
    proof: verification && token ? { intentId: verification.intentId, token } : null,
    /** The clock on the page may lag behind, so the moment of use is checked again. */
    checkProof: (): 'valid' | 'missing' | 'expired' => {
      if (!verification || !token || verification.email !== normalize(getValues('email'))) return 'missing';
      return verification.expiresAt <= Date.now() ? 'expired' : 'valid';
    },
    dropToken,
    code,
    changeCode: (value: string) => {
      setCode(value.replace(/\D/g, '').slice(0, 6));
      setError(null);
    },
    busy,
    error,
    setError,
    retryAfter,
    hasEmail: currentEmail !== '',
    requestCode,
    verifyCode,
    reset,
    /** A code or a token belongs to one address only. */
    emailChanged: (email: string) => {
      if (normalize(email) === currentEmail || (!verification && retryAt === null && busy === 'idle')) return;
      reset();
      onLost();
    },
  };
}

export type EmailVerification = ReturnType<typeof useEmailVerification>;
