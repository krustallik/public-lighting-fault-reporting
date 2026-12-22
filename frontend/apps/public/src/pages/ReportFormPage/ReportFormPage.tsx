import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ReportSummary, ReportSummaryDialog } from '@/components/ReportSummary/ReportSummary';
import { ReportFormLocaleSwitch } from '@/components/ReportFormLocaleSwitch/ReportFormLocaleSwitch';
import { AUSEMIO_INFO_URL, KOSICE_PRIVACY_POLICY_URL } from '@/config/externalLinks';
import { REPORT_FAULT_TYPE_CODES } from '@/config/reportFormOptions';
import {
  useReportFormLocale,
} from '@/context/ReportFormLocaleContext';
import {
  api,
  EmailVerificationApiError,
  LocalTestEndpointError,
  LocalTestTransportUnavailableError,
} from '@/services/api';
import { getLightPoint } from '@/services/lightPointsApi';
import { getReportFormMessages } from '@/i18n/reportFormMessages';
import { buildReportFormData } from '@/utils/buildReportFormData';
import { readReportTarget } from '@/utils/reportNavigationTarget';
import {
  createReportFilesSchema,
  createReportFormSchema,
  createReportFormStep1Schema,
  shouldShowOtherFault,
  type ReportFormValues,
} from '@/schemas/reportSchema';
import {
  INITIAL_REPORT_FORM_VALUES,
  getReportTargetIdentity,
  shouldClearOtherFaultOnTypeChange,
  transitionReportTarget,
} from '@/utils/reportTargetSession';
import {
  createReportDraftId,
  getReportDraftId,
  getReportDraftStep,
  readReportAttachments,
  readReportDraft,
  readReportVerification,
  removeReportAttachments,
  removeReportDraft,
  removeReportVerification,
  markReportAttachmentCleanupPending,
  clearReportAttachmentCleanupPending,
  saveReportAttachments,
  saveReportDraft,
  saveReportVerification,
  REPORT_SUBMISSION_RECEIPT_TTL_MS,
  type PreparedReportSubmission,
} from '@/utils/reportDraftStorage';
import styles from './ReportFormPage.module.css';

function formatWait(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function ReportFormPage() {
  return <ReportFormPageContent />;
}

function ReportFormPageContent() {
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const { locale, messages: storedOnlyMessages } = useReportFormLocale();
  // Whether reports go on to the city system right now. The notice and the consent are worded by it.
  const [forwarding, setForwarding] = useState(false);
  // True only when the consent was ticked under the forwarding notice; a restored tick does not count.
  const [forwardingConsent, setForwardingConsent] = useState(false);
  const messages = useMemo(
    () => forwarding ? getReportFormMessages(locale, true) : storedOnlyMessages,
    [forwarding, locale, storedOnlyMessages]
  );
  const { form: t } = messages;
  const routeDraftId = useMemo(() => getReportDraftId(routeLocation.search), [routeLocation.search]);
  const storedDraft = useMemo(() => readReportDraft(routeDraftId), [routeDraftId]);
  const [step, setStep] = useState<1 | 2 | 3>(
    () => getReportDraftStep(routeLocation.search) ?? storedDraft?.step ?? 1
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submissionPending, setSubmissionPending] = useState(() => storedDraft?.submissionPending ?? false);
  const [submissionPendingSince, setSubmissionPendingSince] = useState<number | null>(
    () => storedDraft?.submissionPendingSince ?? null
  );
  const [submissionRetryClockNow, setSubmissionRetryClockNow] = useState(() => Date.now());
  const submissionRetryBlocked = storedDraft?.submissionRetryBlocked ?? false;
  const submissionRetryUnavailable = submissionPending && (
    submissionRetryBlocked || submissionPendingSince === null ||
    submissionRetryClockNow < submissionPendingSince ||
    submissionRetryClockNow >= submissionPendingSince + REPORT_SUBMISSION_RECEIPT_TTL_MS
  );
  const [preparedSubmission, setPreparedSubmission] = useState<PreparedReportSubmission | null>(
    () => storedDraft?.preparedSubmission ?? null
  );
  // Not null while the city has not confirmed the report: until then the resident waits for its e-mail.
  const [retryNotBefore, setRetryNotBefore] = useState<number | null>(
    () => storedDraft?.submissionRetryNotBefore ?? null
  );
  const retryWaitSeconds = retryNotBefore === null
    ? 0
    : Math.max(0, Math.ceil((retryNotBefore - submissionRetryClockNow) / 1000));
  const awaitingCity = submissionPending && retryNotBefore !== null;
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [attachmentsRestoredDraftId, setAttachmentsRestoredDraftId] = useState<string | null>(null);
  const [attachmentRestoreFailed, setAttachmentRestoreFailed] = useState(false);
  const [attachmentStorageFailed, setAttachmentStorageFailed] = useState(false);
  const [attachmentSaving, setAttachmentSaving] = useState(false);
  const [attachmentCount, setAttachmentCount] = useState(storedDraft?.attachmentCount ?? 0);
  const attachmentCountRef = useRef(attachmentCount);
  attachmentCountRef.current = attachmentCount;
  const [draftStorageFailed, setDraftStorageFailed] = useState(false);
  const [lamp, setLamp] = useState<{ lightPointId: number; inventoryNumber: string } | null>(null);
  const [lampLookupFailed, setLampLookupFailed] = useState(false);
  const [emailVerificationEnabled, setEmailVerificationEnabled] = useState<boolean | null>(null);
  const [emailVerificationStatusFailed, setEmailVerificationStatusFailed] = useState(false);
  const [verificationIntentId, setVerificationIntentId] = useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verificationBusy, setVerificationBusy] = useState<'idle' | 'requesting' | 'verifying'>('idle');
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [verificationExpiresAt, setVerificationExpiresAt] = useState<number | null>(null);
  const [verificationRetryAt, setVerificationRetryAt] = useState<number | null>(null);
  const [verificationRestoredDraftId, setVerificationRestoredDraftId] = useState<string | null>(null);
  // Wall-clock deadlines continue to advance while a mobile device is asleep.
  // The API remains authoritative if the user's clock changes during the flow.
  const [verificationClockNow, setVerificationClockNow] = useState(() => Date.now());
  const pendingFocusField = useRef<string | null>(null);
  const localSubmissionStarted = useRef(false);
  const draftCreationIdentity = useRef<string | null>(null);
  const currentDraftId = useRef(routeDraftId);
  const attachmentSaveSequence = useRef(0);
  const attachmentPersistenceQueue = useRef<Promise<void>>(Promise.resolve());
  const verificationRequestSequence = useRef(0);

  const reportFormSchema = useMemo(() => createReportFormSchema(messages), [messages]);
  const reportFormStep1Schema = useMemo(
    () => createReportFormStep1Schema(messages),
    [messages]
  );
  const reportFilesSchema = useMemo(() => createReportFilesSchema(messages), [messages]);
  const resolver = useMemo(() => zodResolver(reportFormSchema), [reportFormSchema]);

  const reportTarget = useMemo(
    () => readReportTarget(routeLocation.state) ?? storedDraft?.target ?? null,
    [routeLocation.state, storedDraft]
  );
  const selectedLightPointId = reportTarget?.kind === 'light-point'
    ? reportTarget.lightPointId
    : null;

  const hasValidReportTarget = reportTarget != null;
  const reportTargetIdentity = getReportTargetIdentity(selectedLightPointId);
  const previousReportTargetIdentity = useRef(reportTargetIdentity);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    clearErrors,
    getValues,
    trigger,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ReportFormValues>({
    resolver,
    defaultValues: storedDraft?.formValues ?? { ...INITIAL_REPORT_FORM_VALUES },
    shouldFocusError: true,
  });

  const hasValidationErrors = Object.keys(errors).length > 0 || Boolean(fileError);
  const watchedFormValues = watch();
  const watchedFormValuesJson = JSON.stringify(watchedFormValues);
  const faultType = watchedFormValues.faultType;
  const consent = watchedFormValues.consent;
  const currentEmail = watchedFormValues.email ?? '';
  const normalizedCurrentEmail = currentEmail.trim().toLowerCase();
  const verificationExpiresIn = verificationExpiresAt === null
    ? null
    : Math.max(0, Math.ceil((verificationExpiresAt - verificationClockNow) / 1000));
  const verificationRetryAfter = verificationRetryAt === null
    ? 0
    : Math.max(0, Math.ceil((verificationRetryAt - verificationClockNow) / 1000));
  const hasCurrentEmailVerification = Boolean(
    verificationToken &&
    verificationIntentId &&
    verificationEmail === normalizedCurrentEmail &&
    verificationExpiresAt !== null &&
    verificationExpiresAt > Date.now()
  );
  const totalSteps = emailVerificationEnabled ? 3 : 2;
  const attachmentsReady = !attachmentSaving && (!routeDraftId || attachmentsRestoredDraftId === routeDraftId);

  const resetEmailVerification = useCallback(() => {
    verificationRequestSequence.current += 1;
    setVerificationIntentId(null);
    setVerificationEmail('');
    setVerificationCode('');
    setVerificationToken(null);
    setVerificationBusy('idle');
    setVerificationError(null);
    setVerificationExpiresAt(null);
    setVerificationRetryAt(null);
    removeReportVerification(routeDraftId);
  }, [routeDraftId]);

  const handleEmailChange = (nextEmail: string) => {
    const nextNormalized = nextEmail.trim().toLowerCase();
    const hasVerificationState = Boolean(
      verificationEmail || verificationIntentId || verificationToken || verificationRetryAt || verificationBusy !== 'idle'
    );
    if (nextNormalized !== normalizedCurrentEmail && hasVerificationState) {
      resetEmailVerification();
      setStep((current) => current === 3 ? 2 : current);
    }
  };

  useEffect(() => {
    const field = pendingFocusField.current;
    if (!field) return;
    const control = document.getElementById(field) ??
      document.querySelector<HTMLElement>(`[name="${field}"]`);
    if (control instanceof HTMLElement) control.focus();
    pendingFocusField.current = null;
  }, [errors, fileError, step]);

  useEffect(() => {
    clearErrors();
  }, [locale, clearErrors]);

  useEffect(() => {
    let cancelled = false;
    api.getEmailVerificationStatus()
      .then((status) => {
        if (!cancelled) setEmailVerificationEnabled(status.enabled);
      })
      .catch(() => {
        if (!cancelled) setEmailVerificationStatusFailed(true);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void api.getSubmissionForwarding().then((enabled) => { if (!cancelled) setForwarding(enabled); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (forwarding && consent && !forwardingConsent && !submissionPending) setValue('consent', false);
  }, [forwarding, consent, forwardingConsent, submissionPending, setValue]);

  useEffect(() => {
    if (verificationExpiresAt === null && verificationRetryAt === null) return;
    const refreshClock = () => setVerificationClockNow(Date.now());
    const timer = window.setInterval(refreshClock, 1000);
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, [verificationExpiresAt, verificationRetryAt]);

  useEffect(() => {
    if (verificationExpiresIn !== 0 || !verificationToken) return;
    setVerificationToken(null);
    setVerificationError(t.emailVerificationExpired);
    setStep(2);
  }, [verificationExpiresIn, verificationToken, t.emailVerificationExpired]);

  useEffect(() => {
    const previousIdentity = previousReportTargetIdentity.current;
    previousReportTargetIdentity.current = reportTargetIdentity;

    const changed = transitionReportTarget(previousIdentity, reportTargetIdentity, reset);
    if (changed && currentDraftId.current) {
      const previousDraftId = currentDraftId.current;
      removeReportDraft(previousDraftId);
      removeReportVerification(previousDraftId);
      const cleanup = attachmentPersistenceQueue.current
        .catch(() => undefined)
        .then(() => removeReportAttachments(previousDraftId))
        .catch(() => undefined);
      attachmentPersistenceQueue.current = cleanup;
    }
    currentDraftId.current = routeDraftId;
    if (!changed) return;

    draftCreationIdentity.current = null;
    attachmentSaveSequence.current += 1;
    attachmentCountRef.current = 0;
    setSelectedFiles([]);
    setAttachmentCount(0);
    setFileInputKey((key) => key + 1);
    setAttachmentsRestoredDraftId(null);
    setAttachmentRestoreFailed(false);
    setAttachmentStorageFailed(false);
    setAttachmentSaving(false);
    setSubmitError(null);
    setFileError(null);
    setSubmissionPending(false);
    setSubmissionPendingSince(null);
    setPreparedSubmission(null);
    setRetryNotBefore(null);
    setSummaryOpen(false);
    clearErrors();
    resetEmailVerification();
    localSubmissionStarted.current = false;
    setStep(1);
  }, [reportTargetIdentity, reset, clearErrors, resetEmailVerification]);

  useEffect(() => {
    if (!submissionPending) return;
    let disposed = false;
    let deadlineTimer: number | undefined;
    const refreshClock = () => {
      if (!disposed) setSubmissionRetryClockNow(Date.now());
    };
    const retryDeadline = submissionPendingSince === null
      ? Date.now()
      : submissionPendingSince + REPORT_SUBMISSION_RECEIPT_TTL_MS;
    const scheduleDeadlineRefresh = () => {
      const remaining = retryDeadline - Date.now();
      if (remaining <= 0) {
        refreshClock();
        return;
      }
      // Browser timers clamp delays above 2^31-1 ms to an immediate callback.
      deadlineTimer = window.setTimeout(() => {
        refreshClock();
        if (!disposed && Date.now() < retryDeadline) scheduleDeadlineRefresh();
      }, Math.min(remaining, 2_147_000_000));
    };
    refreshClock();
    scheduleDeadlineRefresh();
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      disposed = true;
      if (deadlineTimer !== undefined) window.clearTimeout(deadlineTimer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, [submissionPending, submissionPendingSince]);

  const countingDown = awaitingCity && retryWaitSeconds > 0;
  useEffect(() => {
    if (!countingDown) return;
    const timer = window.setInterval(() => setSubmissionRetryClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [countingDown]);

  useEffect(() => {
    if (!hasValidReportTarget || routeDraftId) return;
    if (draftCreationIdentity.current === reportTargetIdentity) return;
    draftCreationIdentity.current = reportTargetIdentity;
    let draftId: string;
    try {
      draftId = createReportDraftId();
    } catch {
      setDraftStorageFailed(true);
      return;
    }
    const saved = saveReportDraft(draftId, {
      target: reportTarget!,
      formValues: getValues(),
      step,
      attachmentCount: attachmentCountRef.current,
      submissionPending,
      submissionPendingSince,
      submissionRetryBlocked,
      preparedSubmission
    });
    setDraftStorageFailed(!saved);
    const query = new URLSearchParams();
    query.set('draft', draftId);
    query.set('step', String(step));
    navigate({ pathname: routeLocation.pathname, search: `?${query.toString()}` }, {
      replace: true,
      state: routeLocation.state,
    });
  }, [hasValidReportTarget, routeDraftId, reportTargetIdentity, reportTarget, getValues, step, attachmentCount, submissionPending, submissionPendingSince, submissionRetryBlocked, preparedSubmission, navigate, routeLocation.pathname, routeLocation.state]);

  useEffect(() => {
    if (!routeDraftId || !hasValidReportTarget) return;
    const params = new URLSearchParams(routeLocation.search);
    if (params.get('draft') === routeDraftId && params.get('step') === String(step)) return;
    params.set('draft', routeDraftId);
    params.set('step', String(step));
    navigate({ pathname: routeLocation.pathname, search: `?${params.toString()}` }, {
      replace: true,
      state: routeLocation.state,
    });
  }, [step, routeDraftId, hasValidReportTarget, routeLocation.pathname, routeLocation.search, routeLocation.state, navigate]);

  useEffect(() => {
    if (!routeDraftId || !hasValidReportTarget) return;
    const values = JSON.parse(watchedFormValuesJson) as ReportFormValues;
    const saved = saveReportDraft(routeDraftId, {
      target: reportTarget!,
      formValues: values,
      step,
      attachmentCount: attachmentCountRef.current,
      submissionPending,
      submissionPendingSince,
      submissionRetryBlocked,
      preparedSubmission
    });
    setDraftStorageFailed(!saved);
  }, [routeDraftId, hasValidReportTarget, reportTarget, watchedFormValuesJson, step, attachmentCount, submissionPending, submissionPendingSince, submissionRetryBlocked, preparedSubmission]);

  useEffect(() => {
    if (!routeDraftId) {
      setVerificationRestoredDraftId(null);
      return;
    }
    const saved = readReportVerification(routeDraftId);
    if (saved && saved.email === getValues('email').trim().toLowerCase()) {
      setVerificationIntentId(saved.intentId);
      setVerificationEmail(saved.email);
      setVerificationExpiresAt(saved.expiresAt);
      setVerificationRetryAt(saved.retryAt);
      setVerificationToken(saved.verificationToken);
      setVerificationClockNow(Date.now());
    } else {
      removeReportVerification(routeDraftId);
    }
    setVerificationRestoredDraftId(routeDraftId);
  }, [routeDraftId, getValues]);

  useEffect(() => {
    if (!routeDraftId || verificationRestoredDraftId !== routeDraftId) return;
    const hasPendingVerification = Boolean(
      verificationIntentId && verificationEmail && verificationExpiresAt !== null
    );
    saveReportVerification(routeDraftId, hasPendingVerification ? {
      intentId: verificationIntentId!,
      email: verificationEmail,
      expiresAt: verificationExpiresAt!,
      retryAt: verificationRetryAt,
      verificationToken,
    } : null);
  }, [routeDraftId, verificationRestoredDraftId, verificationIntentId, verificationEmail, verificationExpiresAt, verificationRetryAt, verificationToken]);

  useEffect(() => {
    if (!routeDraftId || !hasValidReportTarget) {
      setAttachmentsRestoredDraftId(null);
      return;
    }
    const draft = readReportDraft(routeDraftId);
    if (!draft || getReportTargetIdentity(draft.target.lightPointId) !== reportTargetIdentity || draft.attachmentCount === 0) {
      setSelectedFiles([]);
      setAttachmentRestoreFailed(false);
      setAttachmentsRestoredDraftId(routeDraftId);
      return;
    }
    let cancelled = false;
    setAttachmentsRestoredDraftId(null);
    setAttachmentRestoreFailed(false);
    const restore = attachmentPersistenceQueue.current
      .catch(() => undefined)
      .then(() => readReportAttachments(routeDraftId));
    restore.then((files) => {
      if (cancelled) return;
      setSelectedFiles(files);
      if (files.length !== draft.attachmentCount) {
        setAttachmentRestoreFailed(true);
        setFileError(t.attachmentsRestoreFailed);
      }
      setAttachmentsRestoredDraftId(routeDraftId);
    }).catch(() => {
      if (cancelled) return;
      setAttachmentRestoreFailed(true);
      setFileError(t.attachmentsRestoreFailed);
      setAttachmentsRestoredDraftId(routeDraftId);
    });
    return () => { cancelled = true; };
  }, [routeDraftId, reportTargetIdentity, hasValidReportTarget, t.attachmentsRestoreFailed]);

  useEffect(() => {
    if (!routeDraftId || verificationRestoredDraftId !== routeDraftId || emailVerificationEnabled === null || submissionPending) return;
    if (!emailVerificationEnabled && step === 3) setStep(2);
    else if (emailVerificationEnabled && step === 3 && !hasCurrentEmailVerification) setStep(2);
  }, [routeDraftId, verificationRestoredDraftId, emailVerificationEnabled, step, hasCurrentEmailVerification, submissionPending]);

  useEffect(() => {
    if (!hasValidReportTarget) {
      navigate('/map', { replace: true, state: { notice: 'target-required' } });
    }
  }, [hasValidReportTarget, navigate]);

  // The lamp's city ID is only shown so the resident can see what they are
  // reporting; the backend resolves the lamp again from the id on submit.
  useEffect(() => {
    if (selectedLightPointId == null) {
      setLamp(null);
      setLampLookupFailed(false);
      return;
    }
    let cancelled = false;
    setLamp(null);
    setLampLookupFailed(false);
    getLightPoint(selectedLightPointId)
      .then((point) => {
        if (!cancelled) setLamp({ lightPointId: selectedLightPointId, inventoryNumber: point.inventory_number });
      })
      .catch(() => {
        if (!cancelled) setLampLookupFailed(true);
      });
    return () => { cancelled = true; };
  }, [selectedLightPointId]);

  const persistAttachmentSelection = (files: File[]) => {
    setSelectedFiles(files);
    setAttachmentRestoreFailed(false);
    setAttachmentStorageFailed(false);
    if (!routeDraftId) {
      attachmentCountRef.current = files.length;
      setAttachmentCount(files.length);
      return;
    }
    const sequence = attachmentSaveSequence.current + 1;
    attachmentSaveSequence.current = sequence;
    setAttachmentSaving(true);
    const save = attachmentPersistenceQueue.current
      .catch(() => undefined)
      .then(async () => {
        if (attachmentSaveSequence.current !== sequence) return;
        await saveReportAttachments(routeDraftId, files);
        if (attachmentSaveSequence.current !== sequence) return;
        const saved = saveReportDraft(routeDraftId, {
          target: reportTarget!,
          formValues: getValues(),
          step,
          attachmentCount: files.length,
          submissionPending,
          submissionPendingSince,
          submissionRetryBlocked,
          preparedSubmission
        });
        setDraftStorageFailed(!saved);
        attachmentCountRef.current = files.length;
        setAttachmentCount(files.length);
      });
    attachmentPersistenceQueue.current = save.catch(() => undefined);
    void save.catch(() => {
      if (attachmentSaveSequence.current === sequence) {
        setAttachmentStorageFailed(true);
        attachmentCountRef.current = files.length;
        setAttachmentCount(files.length);
      }
    }).finally(() => {
      if (attachmentSaveSequence.current === sequence) setAttachmentSaving(false);
    });
  };

  const handleFilesChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const list = event.target.files ? Array.from(event.target.files) : [];
    const parsed = reportFilesSchema.safeParse(list);

    if (!parsed.success) {
      persistAttachmentSelection([]);
      event.target.value = '';
      pendingFocusField.current = 'files';
      setFileError(parsed.error.issues[0]?.message ?? messages.validation.invalidFile);
      return;
    }

    persistAttachmentSelection(parsed.data);
  };

  const applyZodErrors = (issues: { path: PropertyKey[]; message: string }[]) => {
    const firstField = issues[0]?.path[0];
    if (typeof firstField === 'string') pendingFocusField.current = firstField;
    clearErrors();
    for (const issue of issues) {
      const field = issue.path[0];
      if (typeof field === 'string') {
        setError(field as keyof ReportFormValues, { message: issue.message });
      }
    }
  };

  const goToNextStep = () => {
    setSubmitError(null);
    setFileError(null);

    const parsed = reportFormStep1Schema.safeParse(getValues());
    if (!parsed.success) {
      applyZodErrors(parsed.error.issues);
      return;
    }

    clearErrors();
    setStep(2);
  };

  const goToPreviousStep = () => {
    setSubmitError(null);
    setStep((current) => current === 3 ? 2 : 1);
  };

  const continueToReview = () => {
    const now = Date.now();
    const currentEmail = getValues('email').trim().toLowerCase();
    if (!verificationIntentId || !verificationToken || verificationEmail !== currentEmail || verificationExpiresAt === null) return;
    if (verificationExpiresAt <= now) {
      setVerificationClockNow(now);
      setVerificationToken(null);
      setVerificationError(t.emailVerificationExpired);
      return;
    }
    setSubmitError(null);
    setVerificationError(null);
    setStep(3);
  };

  const verificationErrorMessage = (error: unknown): string => {
    if (!(error instanceof EmailVerificationApiError)) return t.emailVerificationGenericError;
    if (error.retryAfterSeconds) {
      const now = Date.now();
      setVerificationClockNow(now);
      setVerificationRetryAt(now + error.retryAfterSeconds * 1000);
    }
    if (error.code === 'EMAIL_VERIFICATION_INVALID_EMAIL') return messages.validation.invalidEmail;
    if (error.code === 'EMAIL_VERIFICATION_INVALID_CODE' || error.code === 'EMAIL_VERIFICATION_ALREADY_USED') {
      return t.emailVerificationCodeInvalid;
    }
    if (error.code === 'EMAIL_VERIFICATION_EXPIRED') return t.emailVerificationExpired;
    if (error.code === 'EMAIL_VERIFICATION_RATE_LIMITED' ||
      error.code === 'EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED' ||
      error.code === 'EMAIL_VERIFICATION_SEND_LIMIT' ||
      error.code === 'EMAIL_VERIFICATION_RESEND_COOLDOWN') return t.emailVerificationRateLimited;
    return t.emailVerificationGenericError;
  };

  const requestEmailCode = async (resend: boolean) => {
    if (emailVerificationEnabled !== true || verificationBusy !== 'idle' || verificationRetryAfter > 0) return;
    if (!await trigger('email')) return;
    const email = getValues('email').trim().toLowerCase();
    const intentId = resend && verificationExpiresIn !== 0 ? verificationIntentId ?? undefined : undefined;
    const sequence = verificationRequestSequence.current + 1;
    verificationRequestSequence.current = sequence;
    setVerificationBusy('requesting');
    setVerificationError(null);
    try {
      const result = await api.requestEmailVerificationCode(email, locale, intentId ?? undefined);
      if (verificationRequestSequence.current !== sequence || getValues('email').trim().toLowerCase() !== email) return;
      setVerificationIntentId(result.intentId);
      setVerificationEmail(email);
      setVerificationCode('');
      setVerificationToken(null);
      const now = Date.now();
      setVerificationClockNow(now);
      setVerificationExpiresAt(now + result.expiresInSeconds * 1000);
      setVerificationRetryAt(result.retryAfterSeconds > 0
        ? now + result.retryAfterSeconds * 1000
        : null);
      setVerificationError(null);
    } catch (error) {
      if (verificationRequestSequence.current !== sequence) return;
      const message = verificationErrorMessage(error);
      if (error instanceof EmailVerificationApiError && [
        'EMAIL_VERIFICATION_DELIVERY_UNAVAILABLE',
        'EMAIL_VERIFICATION_EXPIRED',
        'EMAIL_VERIFICATION_NOT_FOUND',
        'EMAIL_VERIFICATION_SEND_LIMIT',
      ].includes(error.code)) {
        resetEmailVerification();
      }
      setVerificationError(message);
    } finally {
      if (verificationRequestSequence.current === sequence) setVerificationBusy('idle');
    }
  };

  const verifyEmailCode = async () => {
    if (emailVerificationEnabled !== true || !verificationIntentId || verificationBusy !== 'idle') return;
    if (!/^\d{6}$/.test(verificationCode)) {
      setVerificationError(t.emailVerificationCodeInvalid);
      return;
    }
    const email = getValues('email').trim().toLowerCase();
    const sequence = verificationRequestSequence.current + 1;
    verificationRequestSequence.current = sequence;
    setVerificationBusy('verifying');
    setVerificationError(null);
    try {
      const result = await api.verifyEmailCode(verificationIntentId, email, verificationCode);
      if (verificationRequestSequence.current !== sequence || getValues('email').trim().toLowerCase() !== email) return;
      setVerificationEmail(email);
      setVerificationToken(result.verificationToken);
      const now = Date.now();
      setVerificationClockNow(now);
      setVerificationExpiresAt(now + result.expiresInSeconds * 1000);
      setVerificationError(null);
      setStep(3);
    } catch (error) {
      if (verificationRequestSequence.current !== sequence) return;
      const message = verificationErrorMessage(error);
      if (error instanceof EmailVerificationApiError && [
        'EMAIL_VERIFICATION_EXPIRED',
        'EMAIL_VERIFICATION_NOT_FOUND',
        'EMAIL_VERIFICATION_ATTEMPTS_EXHAUSTED',
      ].includes(error.code)) {
        resetEmailVerification();
      }
      setVerificationError(message);
    } finally {
      if (verificationRequestSequence.current === sequence) setVerificationBusy('idle');
    }
  };

  const persistSubmissionPending = (
    pending: boolean,
    formValues: ReportFormValues,
    draftStep: 1 | 2 | 3,
    prepared: PreparedReportSubmission | null = preparedSubmission,
    notBefore: number | null = null
  ): boolean => {
    if (!routeDraftId || !reportTarget) return false;
    const pendingSince = pending ? submissionPendingSince ?? Date.now() : null;
    const saved = saveReportDraft(routeDraftId, {
      target: reportTarget,
      formValues,
      step: draftStep,
      attachmentCount: attachmentCountRef.current,
      submissionPending: pending,
      submissionPendingSince: pendingSince,
      submissionRetryBlocked: pending && submissionRetryBlocked,
      submissionRetryNotBefore: notBefore,
      preparedSubmission: pending ? prepared : null
    });
    setDraftStorageFailed(!saved);
    if (saved) setSubmissionPendingSince(pendingSince);
    if (!pending) setRetryNotBefore(null);
    return saved;
  };

  /** Removes everything this browser kept about the report. */
  const discardDraft = async (draftId: string): Promise<'retryable' | 'manual' | undefined> => {
    const cleanupMarkerPersisted = markReportAttachmentCleanupPending(draftId);
    let attachmentCleanupPending = false;
    try {
      await removeReportAttachments(draftId);
      clearReportAttachmentCleanupPending(draftId);
    } catch {
      attachmentCleanupPending = true;
    }
    const reportDraftRemoved = removeReportDraft(draftId);
    removeReportVerification(draftId);
    if (!attachmentCleanupPending) return undefined;
    return cleanupMarkerPersisted || reportDraftRemoved ? 'retryable' : 'manual';
  };

  /** The city's e-mail arrived, so the report it did not confirm to us is settled. */
  const finishConfirmedReport = async () => {
    if (!routeDraftId) return;
    const attachmentCleanup = await discardDraft(routeDraftId);
    navigate('/result', {
      replace: true,
      state: { success: true, forwarded: 'sent', attachmentCleanup, locale: preparedSubmission?.locale ?? locale },
    });
  };

  const onSubmit = async (values: ReportFormValues) => {
    if (!hasValidReportTarget || !routeDraftId || (!submissionPending && step !== totalSteps) || localSubmissionStarted.current) {
      return;
    }
    const retryNow = Date.now();
    const retryWindowExpired = submissionPending && (
      submissionPendingSince === null || retryNow < submissionPendingSince ||
      retryNow >= submissionPendingSince + REPORT_SUBMISSION_RECEIPT_TTL_MS
    );
    if (submissionPending && (submissionRetryBlocked || retryWindowExpired)) {
      setSubmissionRetryClockNow(retryNow);
      return;
    }
    if (submissionPending && retryNotBefore !== null && retryNow < retryNotBefore) return;
    const restoredPreparedSubmission = submissionPending
      ? preparedSubmission ?? readReportDraft(routeDraftId)?.preparedSubmission ?? null
      : null;
    const submittedValues = restoredPreparedSubmission?.formValues ?? (submissionPending ? getValues() : values);

    if (!submissionPending && (emailVerificationEnabled === null || emailVerificationStatusFailed)) {
      setSubmitError(t.emailVerificationStatusUnavailable);
      return;
    }
    if (!submissionPending && emailVerificationEnabled && (!verificationIntentId || !verificationToken || verificationEmail !== submittedValues.email.trim().toLowerCase())) {
      setSubmitError(t.emailVerificationGenericError);
      setStep(2);
      return;
    }
    if (!submissionPending && emailVerificationEnabled && verificationExpiresAt !== null && verificationExpiresAt <= Date.now()) {
      setVerificationClockNow(Date.now());
      setVerificationToken(null);
      setSubmitError(t.emailVerificationExpired);
      setStep(2);
      return;
    }

    setSubmitError(null);
    setFileError(null);

    if (!attachmentsReady || attachmentRestoreFailed) {
      setFileError(t.attachmentsRestoreFailed);
      return;
    }

    const filesCheck = reportFilesSchema.safeParse(selectedFiles);
    if (!filesCheck.success) {
      pendingFocusField.current = 'files';
      setFileError(filesCheck.error.issues[0]?.message ?? messages.validation.invalidFile);
      setStep(2);
      return;
    }

    localSubmissionStarted.current = true;

    const submissionLocale = restoredPreparedSubmission?.locale ?? locale;
    const preparedValues: ReportFormValues = {
      ...submittedValues,
      detailDescription: submittedValues.detailDescription?.trim() ?? '',
    };
    const agreedToForwarding = restoredPreparedSubmission?.forwardingConsent ?? (forwarding && forwardingConsent);
    const formData = buildReportFormData(
      preparedValues,
      filesCheck.data,
      submissionLocale,
      selectedLightPointId!,
      routeDraftId,
      agreedToForwarding
    );
    if (emailVerificationEnabled && verificationIntentId && verificationToken) {
      formData.set('emailVerificationIntentId', verificationIntentId);
      formData.set('emailVerificationToken', verificationToken);
    }

    const preparedForRetry: PreparedReportSubmission = {
      formValues: preparedValues,
      locale: submissionLocale,
      ...(agreedToForwarding ? { forwardingConsent: true } : {}),
    };
    if (!persistSubmissionPending(true, submittedValues, step, preparedForRetry)) {
      localSubmissionStarted.current = false;
      setSubmitError(t.draftStorageFailed);
      return;
    }
    setPreparedSubmission(preparedForRetry);
    if (!submissionPending) setSubmissionPending(true);

    try {
      const result = await api.sendLocalTestSubmission(formData);
      if (result.unconfirmed) {
        const now = Date.now();
        const notBefore = now + (result.retryAfterSeconds ?? 0) * 1000;
        persistSubmissionPending(true, submittedValues, step, preparedForRetry, notBefore);
        setSubmissionRetryClockNow(now);
        setRetryNotBefore(notBefore);
        localSubmissionStarted.current = false;
        return;
      }
      const attachmentCleanup = await discardDraft(routeDraftId);
      navigate('/result', {
        replace: true,
        state: {
          success: true,
          message: result.forwarded
            ? 'The report was sent to AUSEMIO.'
            : 'Local metadata history was updated; nothing was sent to AUSEMIO.',
          forwarded: result.forwarded ? 'sent' : (forwarding || awaitingCity) && result.duplicate ? 'repeat' : undefined,
          status: result.status,
          alreadyRecorded: result.duplicate === true,
          attachmentCleanup,
          locale: submissionLocale,
        },
      });
    } catch (err) {
      // Neither answer left anything recorded, so the same form can simply be sent again.
      if (err instanceof LocalTestEndpointError &&
        (err.code === 'REPORT_FORWARDING_CONSENT_REQUIRED' || err.code === 'REPORT_FORWARDING_FAILED')) {
        persistSubmissionPending(false, getValues(), step, null);
        setSubmissionPending(false);
        setPreparedSubmission(null);
        localSubmissionStarted.current = false;
        if (err.code === 'REPORT_FORWARDING_CONSENT_REQUIRED') {
          setForwarding(true);
          setForwardingConsent(false);
          setStep(2);
          setSubmitError(t.forwardingConsentNeeded);
        } else {
          setSubmitError(t.forwardingFailed);
        }
        return;
      }
      if (err instanceof LocalTestEndpointError && err.code === 'EMAIL_VERIFICATION_REQUIRED') {
        persistSubmissionPending(false, getValues(), 2, null);
        setSubmissionPending(false);
        setPreparedSubmission(null);
        resetEmailVerification();
        setVerificationError(t.emailVerificationExpired);
        setStep(2);
        localSubmissionStarted.current = false;
        return;
      }
      if (emailVerificationEnabled && (
        err instanceof LocalTestTransportUnavailableError ||
        (err instanceof LocalTestEndpointError &&
          err.status === 503 &&
          err.code === 'LOCAL_TEST_SUBMISSION_UNAVAILABLE')
      )) {
        localSubmissionStarted.current = false;
        setSubmitError(t.emailVerificationGenericError);
        return;
      }
      // Refusing a repeat for its frequency says nothing about the attempt it repeats, so that one stays locked.
      const repeatPostponed = submissionPending && err instanceof LocalTestEndpointError && err.status === 429;
      if (err instanceof LocalTestEndpointError && err.status >= 400 && err.status < 500 && !repeatPostponed) {
        persistSubmissionPending(false, getValues(), step, null);
        setSubmissionPending(false);
        setPreparedSubmission(null);
      }
      localSubmissionStarted.current = false;
      const message = err instanceof Error ? err.message : messages.form.submitFailed;
      setSubmitError(message);
      navigate('/result', {
        state: {
          success: false,
          errorCode:
            err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
              ? err.code
              : undefined,
          message,
          returnTo: `${routeLocation.pathname}${routeLocation.search}`,
          locale,
        },
      });
    }
  };

  /** Without e-mail verification there is no third step, so the summary opens over the form. */
  const reviewOrSubmit = (values: ReportFormValues) => {
    if (submissionPending || step !== 2 || emailVerificationEnabled !== false) return onSubmit(values);
    setSubmitError(null);
    setSummaryOpen(true);
  };

  /** Step 2 can be opened by its address; the fields that are missing are then on step 1. */
  const showStepWithErrors = (invalid: FieldErrors<ReportFormValues>) => {
    const firstMissing = (['faultType', 'otherFaultText', 'phone'] as const).find((field) => invalid[field]);
    if (!firstMissing) return;
    pendingFocusField.current = firstMissing;
    setStep(1);
  };

  if (!hasValidReportTarget) {
    return null;
  }

  const summary = {
    messages,
    values: watchedFormValues,
    lamp: lamp?.inventoryNumber ?? `#${selectedLightPointId}`,
    fileNames: selectedFiles.map((file) => file.name),
  };
  const detailRegistration = register('detailDescription');
  const faultTypeRegistration = register('faultType');
  const phoneRegistration = register('phone');
  const emailRegistration = register('email');

  return (
    <section className={styles.section}>
      <header className={styles.pageHeader}>
        <h1 className={styles.heading}>{t.title}</h1>
        <p className={styles.stepIndicator}>{t.step(step, totalSteps)}</p>
        <p className={styles.testModeHint}>{t.testModeHint}</p>
        <p className={styles.hint} role="note">{t.draftStorageNotice}</p>
        {draftStorageFailed && <p className={styles.error} role="alert">{t.draftStorageFailed}</p>}
        <p className={styles.localeHint}>
          {t.languageFieldLabel}
        </p>
      </header>

      <form className={styles.form} onSubmit={handleSubmit(reviewOrSubmit, showStepWithErrors)} noValidate>
        <fieldset className={styles.submissionFields} disabled={isSubmitting || submissionPending}>
        {hasValidationErrors && (
          <p className={styles.errorSummary} role="alert" aria-live="assertive" aria-atomic="true">
            {t.errorSummary}
          </p>
        )}
        {submissionPending ? (
          <p className={styles.backToMapLink} aria-disabled="true">← {t.backToMap}</p>
        ) : (
          <Link to="/map" className={styles.backToMapLink}>
            ← {t.backToMap}
          </Link>
        )}

        {step === 1 && (
          <>
            <div className={`${styles.field} ${styles.selectedLamp}`} data-testid="selected-lamp">
              <p className={styles.readOnlyLabel}>{t.selectedLampLabel}</p>
              {lamp ? (
                <p><strong>{lamp.inventoryNumber}</strong></p>
              ) : lampLookupFailed ? (
                <p className={styles.hint} role="status">{t.selectedLampLookupFailed}</p>
              ) : (
                <p className={styles.hint} role="status">{t.selectedLampLoading}</p>
              )}
              <p className={styles.hint}>{t.selectedLampHint}</p>
            </div>

            <div className={styles.field}>
              <label htmlFor="detailDescription">{t.detailLabel}</label>
              <textarea
                id="detailDescription"
                rows={3}
                aria-invalid={Boolean(errors.detailDescription)}
                aria-describedby={errors.detailDescription ? 'detailDescription-error' : undefined}
                {...detailRegistration}
              />
              {errors.detailDescription && (
                <span className={styles.error} id="detailDescription-error">{errors.detailDescription.message}</span>
              )}
            </div>

            <fieldset
              className={`${styles.fieldset} ${styles.radioFieldset}`}
              aria-invalid={Boolean(errors.faultType)}
              aria-describedby={errors.faultType ? 'faultType-error' : undefined}
            >
              <legend>{t.faultTypeLabel} *</legend>
              <div className={styles.radioGroup}>
                {REPORT_FAULT_TYPE_CODES.map((code) => (
                  <label className={styles.radioOption} htmlFor={`faultType-${code}`} key={code}>
                    <input
                      id={`faultType-${code}`}
                      type="radio"
                      value={code}
                      aria-invalid={Boolean(errors.faultType)}
                      {...faultTypeRegistration}
                      onChange={(event) => {
                        const previousFault = getValues('faultType');
                        const nextFault = event.currentTarget.value;
                        void faultTypeRegistration.onChange(event);
                        if (shouldClearOtherFaultOnTypeChange(previousFault, nextFault)) {
                          setValue('otherFaultText', '', { shouldDirty: true, shouldValidate: false });
                        }
                      }}
                    />
                    <span>{messages.faultTypes[code]}</span>
                  </label>
                ))}
              </div>
              {errors.faultType && (
                <span className={styles.error} id="faultType-error">{errors.faultType.message}</span>
              )}
            </fieldset>

            {shouldShowOtherFault(faultType) && (
              <div className={styles.field}>
                <label htmlFor="otherFaultText">{t.otherFaultLabel}</label>
                <textarea
                  id="otherFaultText"
                  rows={3}
                  aria-invalid={Boolean(errors.otherFaultText)}
                  aria-describedby={errors.otherFaultText ? 'otherFaultText-error' : undefined}
                  {...register('otherFaultText')}
                />
                {errors.otherFaultText && (
                  <span className={styles.error} id="otherFaultText-error">{errors.otherFaultText.message}</span>
                )}
              </div>
            )}

            <div className={styles.field}>
              <label htmlFor="phone">{t.phoneLabel} *</label>
              <input
                id="phone"
                type="tel"
                aria-required="true"
                aria-invalid={Boolean(errors.phone)}
                autoComplete="tel"
                inputMode="tel"
                aria-describedby={[errors.phone ? 'phone-error' : '', 'phone-hint'].filter(Boolean).join(' ')}
                {...phoneRegistration}
                onChange={(event) => {
                  void phoneRegistration.onChange(event);
                  if (errors.phone) void trigger('phone');
                }}
              />
              <p className={styles.hint} id="phone-hint">{t.phoneHint}</p>
              {errors.phone && <span className={styles.error} id="phone-error">{errors.phone.message}</span>}
            </div>

          </>
        )}

        {step === 2 && (
          <>
            {/* Attachments are presented first as requested; this is a local product control. */}
            <div className={styles.field}>
              <label htmlFor="files">{t.attachmentsLabel}</label>
              <input
                key={fileInputKey}
                id="files"
                type="file"
                multiple
                disabled={!attachmentsReady}
                aria-invalid={Boolean(fileError)}
                aria-describedby={fileError ? 'files-error' : undefined}
                onChange={handleFilesChange}
              />
              <p className={styles.hint}>{t.attachmentsHint}</p>
              {!attachmentsReady && <p className={styles.hint} role="status">{t.attachmentsRestoring}</p>}
              {attachmentSaving && <p className={styles.hint} role="status">{t.attachmentsSaving}</p>}
              {attachmentStorageFailed && <p className={styles.error} role="alert">{t.attachmentsSaveFailed}</p>}
              {selectedFiles.length > 0 && (
                <ul className={styles.fileList}>
                  {selectedFiles.map((file) => (
                    <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                      {file.name} ({Math.round(file.size / 1024)} KB)
                    </li>
                  ))}
                </ul>
              )}
              {fileError && <span className={styles.error} id="files-error">{fileError}</span>}
            </div>

            <fieldset className={styles.fieldset}>
              <legend>{t.contactLegend}</legend>

              <div className={styles.field}>
                <label htmlFor="email">{t.emailLabel} *</label>
                <input
                  id="email"
                  type="email"
                  aria-required="true"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  autoComplete="email"
                  {...emailRegistration}
                  onChange={(event) => {
                    void emailRegistration.onChange(event);
                    handleEmailChange(event.currentTarget.value);
                  }}
                />
                {errors.email && <span className={styles.error} id="email-error">{errors.email.message}</span>}
              </div>
            </fieldset>

            {emailVerificationEnabled === true && (
              <fieldset className={styles.fieldset} aria-describedby="email-verification-hint">
                <legend>{t.emailVerificationLegend}</legend>
                <p className={styles.hint} id="email-verification-hint">{t.emailVerificationHint}</p>
                {hasCurrentEmailVerification ? (
                  <p className={styles.verificationStatus} role="status">{t.emailVerificationVerified}</p>
                ) : (
                  <>
                    {verificationIntentId && verificationExpiresIn === 0 && (
                      <p className={styles.error} role="alert">{t.emailVerificationExpired}</p>
                    )}
                    {verificationIntentId && verificationExpiresIn !== 0 && (
                      <div className={styles.field}>
                        <label htmlFor="email-verification-code">{t.emailVerificationCodeLabel}</label>
                        <input
                          id="email-verification-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          value={verificationCode}
                          aria-invalid={Boolean(verificationError)}
                          aria-describedby={verificationError ? 'email-verification-error' : undefined}
                          onChange={(event) => {
                            setVerificationCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 6));
                            setVerificationError(null);
                          }}
                        />
                      </div>
                    )}
                    {verificationIntentId && verificationExpiresIn !== 0 && (
                      <p className={styles.verificationStatus} role="status">{t.emailVerificationSent}</p>
                    )}
                    <div className={styles.verificationActions}>
                      {(!verificationIntentId || verificationExpiresIn === 0) && (
                        <button
                          type="button"
                          className={styles.buttonSecondary}
                          onClick={() => void requestEmailCode(false)}
                          disabled={verificationBusy !== 'idle' || verificationRetryAfter > 0 || !normalizedCurrentEmail}
                        >
                          {verificationBusy === 'requesting' ? t.submitting : t.emailVerificationSend}
                        </button>
                      )}
                      {verificationIntentId && verificationExpiresIn !== 0 && (
                        <>
                          <button
                            type="button"
                            className={styles.buttonSecondary}
                            onClick={() => void verifyEmailCode()}
                            disabled={verificationBusy !== 'idle' || verificationCode.length !== 6}
                          >
                            {verificationBusy === 'verifying' ? t.submitting : t.emailVerificationVerify}
                          </button>
                          <button
                            type="button"
                            className={styles.buttonSecondary}
                            onClick={() => void requestEmailCode(true)}
                            disabled={verificationBusy !== 'idle' || verificationRetryAfter > 0}
                          >
                            {t.emailVerificationResend}
                          </button>
                        </>
                      )}
                    </div>
                    {verificationRetryAfter > 0 && (
                      <p className={styles.hint} role="timer" aria-live="off">
                        {verificationIntentId
                          ? t.emailVerificationResendCountdown(verificationRetryAfter)
                          : t.emailVerificationRequestCountdown(verificationRetryAfter)}
                      </p>
                    )}
                    {verificationError && (
                      <p className={styles.error} id="email-verification-error" role="alert">{verificationError}</p>
                    )}
                  </>
                )}
              </fieldset>
            )}

          </>
        )}

        {(step === 2 || step === 3) && (
          <div className={styles.consentBlock}>
            <label className={styles.consentLabel}>
              <input
                id="consent"
                type="checkbox"
                aria-invalid={Boolean(errors.consent)}
                aria-describedby={errors.consent ? 'consent-error' : undefined}
                {...register('consent', { onChange: (event) => setForwardingConsent(forwarding && event.target.checked) })}
              />
              <span>{t.consentCheckbox}</span>
            </label>
            <p className={styles.consentLinks}>
              <a
                href={KOSICE_PRIVACY_POLICY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.consentLink}
              >
                {t.consentPrivacyLink}
              </a>
            </p>
            <p className={styles.consentNotice}>
              {t.consentDataNoticeBefore}
              <a
                href={AUSEMIO_INFO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.consentLink}
              >
                {t.consentDataNoticeLinkLabel}
              </a>
              {t.consentDataNoticeAfter}
            </p>
            {errors.consent && <span className={styles.error} id="consent-error">{errors.consent.message}</span>}
          </div>
        )}
        </fieldset>

        {awaitingCity && !isSubmitting && (
          <section className={styles.awaitingCity} role="status">
            <h2>{t.unconfirmedTitle}</h2>
            <p>{(retryWaitSeconds > 0 ? t.unconfirmedWaiting : t.unconfirmedRepeat)(preparedSubmission?.formValues.email ?? currentEmail)}</p>
          </section>
        )}

        {submissionPending && !awaitingCity && !isSubmitting && (
          <p className={styles.error} role="alert">
            {submissionRetryUnavailable ? t.submissionRetryUnavailable : t.submissionRetryPending}
          </p>
        )}

        {step === 2 && emailVerificationEnabled === null && !emailVerificationStatusFailed && (
          <p className={styles.verificationStatus} role="status" aria-live="polite">
            {t.emailVerificationChecking}
          </p>
        )}

        {step === 3 && emailVerificationEnabled === true && (
          <fieldset className={styles.fieldset}>
            <legend>{t.reviewTitle}</legend>
            <ReportSummary {...summary} emailLabel={t.reviewEmail} />
            <p className={styles.hint}>{t.reviewFinalHint}</p>
            {verificationExpiresIn === 0 && (
              <p className={styles.error} role="alert">{t.emailVerificationExpired}</p>
            )}
          </fieldset>
        )}

        {emailVerificationStatusFailed && (
          <p className={styles.error} role="alert">{t.emailVerificationStatusUnavailable}</p>
        )}

        {submitError && <p className={styles.error} role="alert">{submitError}</p>}

        <div className={styles.formFooter} data-testid="report-form-footer">
          {!submissionPending && <ReportFormLocaleSwitch compact />}

          <div className={styles.actions}>
            {(step === 2 || step === 3) && (
              <button
                type="button"
                className={styles.buttonSecondary}
                onClick={goToPreviousStep}
                disabled={isSubmitting || submissionPending}
              >
                {t.back}
              </button>
            )}

            {step === 1 && (
              <button
                type="button"
                className={styles.button}
                onClick={goToNextStep}
              >
                {t.next}
              </button>
            )}

            {!submissionPending && step === 2 && emailVerificationEnabled === true && hasCurrentEmailVerification && (
              <button
                type="button"
                className={styles.button}
                onClick={continueToReview}
                disabled={isSubmitting || verificationBusy !== 'idle'}
              >
                {t.emailVerificationContinue}
              </button>
            )}

            {!submissionPending && step === 2 && emailVerificationEnabled === false && (
              <button
                type="submit"
                className={styles.button}
                disabled={isSubmitting || !consent || !attachmentsReady || attachmentRestoreFailed}
              >
                {isSubmitting ? t.submitting : t.emailVerificationContinue}
              </button>
            )}
            {!submissionPending && step === 3 && emailVerificationEnabled === true && (
              <button
                type="submit"
                className={styles.button}
                disabled={isSubmitting || !consent || !verificationToken || verificationExpiresIn === 0 || !attachmentsReady || attachmentRestoreFailed}
              >
                {isSubmitting ? t.submitting : t.submit}
              </button>
            )}
            {awaitingCity && (
              <button
                type="button"
                className={styles.buttonSecondary}
                onClick={() => void finishConfirmedReport()}
                disabled={isSubmitting}
              >
                {t.unconfirmedArrived}
              </button>
            )}
            {submissionPending && (
              <button
                type="submit"
                className={styles.button}
                disabled={isSubmitting || countingDown || submissionRetryUnavailable || !consent || !attachmentsReady || attachmentRestoreFailed}
              >
                {isSubmitting ? t.submitting : countingDown ? t.unconfirmedRetryIn(formatWait(retryWaitSeconds)) : awaitingCity ? t.unconfirmedRetry : t.retrySubmission}
              </button>
            )}
          </div>
        </div>
        {summaryOpen && (
          <ReportSummaryDialog
            {...summary}
            emailLabel={t.emailLabel}
            onEdit={() => setSummaryOpen(false)}
            onSend={() => {
              setSummaryOpen(false);
              void handleSubmit(onSubmit, showStepWithErrors)();
            }}
          />
        )}
      </form>
    </section>
  );
}
