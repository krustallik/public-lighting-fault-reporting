import { useEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { ReportFormLocale } from '@/i18n/reportFormLocale';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { ReportFormValues } from '@/schemas/reportSchema';
import { api, EmailVerificationApiError } from '@/services/api';
import { normalizePhone } from '@/utils/phone';
import { readPhoneVerification, savePhoneVerification, type StoredPhoneVerification } from '@/utils/reportDraftStorage';
import { endsVerification, verificationErrorMessage } from '../verificationErrors';
import { secondsUntil, useClock } from './useClock';

type Verification = Omit<StoredPhoneVerification, 'retryAt'>;

interface PhoneVerificationOptions {
  draftId: string;
  form: UseFormReturn<ReportFormValues>;
  locale: ReportFormLocale;
  messages: ReportFormMessages;
  onLost: () => void;
}

/** Proof that the phone number belongs to the resident: a 6-digit SMS code exchanged for a token. */
export function usePhoneVerification({ draftId, form, locale, messages, onLost }: PhoneVerificationOptions) {
  const { getValues, trigger, watch } = form;
  const currentPhone = normalizePhone(watch('phone')) ?? '';
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [restored] = useState(() => {
    const stored = readPhoneVerification(draftId);
    return stored?.phone === currentPhone ? stored : null;
  });
  const [verification, setVerification] = useState<Verification | null>(restored);
  const [retryAt, setRetryAt] = useState(restored?.retryAt ?? null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'idle' | 'requesting' | 'verifying'>('idle');
  const [error, setError] = useState<string | null>(null);
  const latestRequest = useRef(0);
  const { now, refresh } = useClock(verification || retryAt !== null ? 1000 : null);

  const expired = verification !== null && verification.expiresAt <= now;
  const retryAfter = retryAt === null ? 0 : secondsUntil(retryAt, now);
  const token = verification?.verificationToken ?? null;
  const verified = token !== null && !expired && verification?.phone === currentPhone;

  useEffect(() => {
    let cancelled = false;
    api
      .getPhoneVerificationStatus()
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
    savePhoneVerification(
      draftId,
      verification && {
        intentId: verification.intentId,
        phone: verification.phone,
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

  const run = async (
    kind: 'requesting' | 'verifying',
    request: (phone: string) => Promise<(receivedAt: number) => void>,
  ) => {
    const phone = normalizePhone(getValues('phone'));
    if (!phone) return;
    const sequence = latestRequest.current + 1;
    latestRequest.current = sequence;
    setBusy(kind);
    setError(null);
    try {
      const applyResult = await request(phone);
      if (latestRequest.current !== sequence || normalizePhone(getValues('phone')) !== phone) return;
      applyResult(refresh());
    } catch (failure) {
      if (latestRequest.current !== sequence) return;
      if (failure instanceof EmailVerificationApiError) {
        if (endsVerification(kind, failure.code)) reset();
        else if (failure.retryAfterSeconds) setRetryAt(refresh() + failure.retryAfterSeconds * 1000);
      }
      setError(verificationErrorMessage(failure, messages));
    } finally {
      if (latestRequest.current === sequence) setBusy('idle');
    }
  };

  const requestCode = async () => {
    if (enabled !== true || busy !== 'idle' || retryAfter > 0 || !(await trigger('phone'))) return;
    const intentId = verification && !expired ? verification.intentId : undefined;
    await run('requesting', async (phone) => {
      const result = await api.requestPhoneVerificationCode(phone, locale, intentId);
      return (receivedAt) => {
        setVerification({
          intentId: result.intentId,
          phone,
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
    await run('verifying', async (phone) => {
      const result = await api.verifyPhoneCode(intentId, phone, code);
      return (receivedAt) => {
        setVerification({
          intentId,
          phone,
          expiresAt: receivedAt + result.expiresInSeconds * 1000,
          verificationToken: result.verificationToken,
        });
      };
    });
  };

  return {
    enabled,
    statusFailed,
    codeSent: verification !== null && !expired,
    expired,
    verified,
    hasPhone: currentPhone.length > 0,
    code,
    busy,
    error,
    retryAfter,
    proof: verified && verification && token ? { intentId: verification.intentId, token } : null,
    changeCode: (next: string) => {
      setCode(next.replace(/\D/g, '').slice(0, 6));
      setError(null);
    },
    phoneChanged: (next: string) => {
      if (verification && verification.phone !== (normalizePhone(next) ?? '')) reset();
      else setError(null);
    },
    checkProof: (): 'valid' | 'expired' | 'missing' => {
      if (!verification || !token || verification.phone !== (normalizePhone(getValues('phone')) ?? '')) {
        return 'missing';
      }
      return verification.expiresAt > refresh() ? 'valid' : 'expired';
    },
    requestCode,
    verifyCode,
    reset,
    dropToken,
    setError,
  };
}

export type PhoneVerification = ReturnType<typeof usePhoneVerification>;
