import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { ReportFormValues } from '@/schemas/reportSchema';
import { api, ReportSubmissionError } from '@/services/api';
import type { ReportResultState } from '@/types/reportResult';
import type { ReportReceipt } from '@/types/reportSubmission';
import { buildReportFormData } from '@/utils/buildReportFormData';
import type { PreparedReportSubmission } from '@/utils/reportDraftStorage';
import { discardReport } from '../discardReport';
import type { EmailVerification } from './useEmailVerification';
import type { Forwarding } from './useForwarding';
import { mayRepeatNow, type PendingSubmission, type PendingSubmissionState } from './usePendingSubmission';
import type { PhoneVerification } from './usePhoneVerification';
import type { ReportAttachments } from './useReportAttachments';
import type { ReportDraft, ReportStep } from './useReportDraft';

interface SubmitReportOptions {
  lightPointId: number;
  step: ReportStep;
  lastStep: ReportStep;
  setStep: (step: ReportStep) => void;
  draft: ReportDraft;
  attachments: ReportAttachments;
  verification: EmailVerification;
  phoneVerification: PhoneVerification;
  forwarding: Forwarding;
  submission: PendingSubmissionState;
}

/**
 * Sends the report. It is locked in the draft before the request leaves, so when the answer gets
 * lost, only the same report with the same id can be sent again and the server recognises it.
 * In a browser that forbids storage the lock lasts as long as the page; the id stays in its address.
 */
export function useSubmitReport(options: SubmitReportOptions) {
  const {
    lightPointId,
    step,
    lastStep,
    setStep,
    draft,
    attachments,
    verification,
    phoneVerification,
    forwarding,
    submission,
  } = options;
  const {
    locale,
    messages: { form: t },
  } = forwarding;
  const { pending } = submission;
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  const showResult = (state: ReportResultState, replace: boolean): void => {
    void navigate('/result', { replace, state });
  };

  /** Opens the form again: this attempt left nothing recorded anywhere. */
  const unlock = (atStep: ReportStep = step) => {
    draft.save({ step: atStep, pending: null });
    submission.changePending(null);
  };

  const refuse = (message: string, atStep: ReportStep = step) => {
    setError(message);
    setStep(atStep);
  };

  const contactsAreProven = (): boolean => {
    if (phoneVerification.enabled === null) {
      refuse(t.emailVerificationStatusUnavailable);
      return false;
    }
    if (phoneVerification.enabled) {
      const phoneProof = phoneVerification.checkProof();
      if (phoneProof === 'missing') {
        phoneVerification.setError(t.phoneVerificationRequired);
        refuse(t.phoneVerificationRequired, 1);
        return false;
      }
      if (phoneProof === 'expired') {
        phoneVerification.dropToken();
        refuse(t.emailVerificationExpired, 1);
        return false;
      }
    }
    if (verification.enabled === null) {
      refuse(t.emailVerificationStatusUnavailable);
      return false;
    }
    if (!verification.enabled) return true;
    const proof = verification.checkProof();
    if (proof === 'missing') refuse(t.emailVerificationGenericError, 2);
    if (proof === 'expired') {
      verification.dropToken();
      refuse(t.emailVerificationExpired, 2);
    }
    return proof === 'valid';
  };

  const prepare = (values: ReportFormValues): PreparedReportSubmission => ({
    formValues: { ...values, detailDescription: values.detailDescription?.trim() ?? '' },
    locale,
    ...(forwarding.agreed ? { forwardingConsent: true } : {}),
  });

  const buildRequest = (prepared: PreparedReportSubmission): FormData => {
    const request = buildReportFormData(
      prepared.formValues,
      attachments.files,
      prepared.locale,
      lightPointId,
      draft.draftId,
      prepared.forwardingConsent,
    );
    if (verification.enabled && verification.proof) {
      request.set('emailVerificationIntentId', verification.proof.intentId);
      request.set('emailVerificationToken', verification.proof.token);
    }
    if (phoneVerification.enabled && phoneVerification.proof) {
      request.set('phoneVerificationIntentId', phoneVerification.proof.intentId);
      request.set('phoneVerificationToken', phoneVerification.proof.token);
    }
    return request;
  };

  const handleReceipt = async (receipt: ReportReceipt, locked: PendingSubmission, reportLocale: typeof locale) => {
    if (receipt.unconfirmed) {
      const waiting = { ...locked, retryNotBefore: Date.now() + (receipt.retryAfterSeconds ?? 0) * 1000 };
      draft.save({ pending: waiting });
      submission.changePending(waiting);
      sending.current = false;
      return;
    }
    const attachmentCleanup = await discardReport(draft.draftId);
    const repeatedForCity = (forwarding.forwarding || submission.awaitingCity) && receipt.duplicate;
    showResult(
      {
        success: true,
        forwarded: receipt.forwarded ? 'sent' : repeatedForCity ? 'repeat' : undefined,
        alreadyRecorded: receipt.duplicate,
        attachmentCleanup,
        locale: reportLocale,
      },
      true,
    );
  };

  const handleFailure = (failure: unknown) => {
    sending.current = false;
    const { code, status } = failure instanceof ReportSubmissionError ? failure : { code: undefined, status: 0 };
    switch (code) {
      case 'REPORT_FORWARDING_CONSENT_REQUIRED':
        unlock();
        forwarding.askForConsentAgain();
        refuse(t.forwardingConsentNeeded, 2);
        return;
      case 'REPORT_FORWARDING_FAILED':
        unlock();
        refuse(t.forwardingFailed);
        return;
      case 'EMAIL_VERIFICATION_REQUIRED':
        unlock(2);
        verification.reset();
        verification.setError(t.emailVerificationExpired);
        setStep(2);
        return;
      case 'PHONE_VERIFICATION_REQUIRED':
        unlock(1);
        phoneVerification.reset();
        phoneVerification.setError(t.emailVerificationExpired);
        setStep(1);
        return;
      case 'REPORT_CONNECTION_FAILED':
      case 'REPORT_UNAVAILABLE':
        if (!verification.enabled) break;
        refuse(t.emailVerificationGenericError);
        return;
    }
    // Refusing a repeat for its frequency says nothing about the attempt it repeats, so that one stays locked.
    const repeatPostponed = pending !== null && status === 429;
    if (status >= 400 && status < 500 && !repeatPostponed) unlock();
    showResult({ success: false, errorCode: code, returnTo: `${pathname}${search}`, locale }, false);
  };

  const submit = async (values: ReportFormValues) => {
    if (sending.current) return;
    if (pending) {
      submission.refreshClock();
      if (!mayRepeatNow(pending)) return;
    } else if (step !== lastStep || !contactsAreProven()) return;

    setError(null);
    if (!attachments.complete) return;
    if (!attachments.isValid()) {
      setStep(2);
      return;
    }

    sending.current = true;
    const prepared = pending?.prepared ?? prepare(values);
    const locked: PendingSubmission = {
      since: pending?.since ?? Date.now(),
      prepared,
      retryNotBefore: pending?.retryNotBefore ?? null,
      retryBlocked: false,
    };
    draft.save({ pending: locked });
    submission.changePending(locked);

    try {
      const receipt = await api.submitReport(buildRequest(prepared));
      await handleReceipt(receipt, locked, prepared.locale);
    } catch (failure) {
      handleFailure(failure);
    }
  };

  /** The city's e-mail arrived, so the report it did not confirm to us is settled. */
  const finishConfirmed = async () => {
    const attachmentCleanup = await discardReport(draft.draftId);
    showResult(
      { success: true, forwarded: 'sent', attachmentCleanup, locale: pending?.prepared?.locale ?? locale },
      true,
    );
  };

  return { submit, finishConfirmed, error, clearError: () => setError(null) };
}
