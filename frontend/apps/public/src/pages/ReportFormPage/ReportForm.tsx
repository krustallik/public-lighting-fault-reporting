import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation } from 'react-router-dom';
import { ReportSummary, ReportSummaryDialog } from '@/components/ReportSummary/ReportSummary';
import { createReportFormSchema, type ReportFormValues } from '@/schemas/reportSchema';
import { getReportDraftStep, type StoredReportDraft } from '@/utils/reportDraftStorage';
import { ConsentBlock } from './components/ConsentBlock';
import { ContactStep } from './components/ContactStep';
import { FaultStep } from './components/FaultStep';
import { FormActions } from './components/FormActions';
import { PendingNotice } from './components/PendingNotice';
import { EMPTY_REPORT_FORM } from './emptyReportForm';
import { useEmailVerification } from './hooks/useEmailVerification';
import { useFocusAfterRender } from './hooks/useFocusAfterRender';
import { useForwarding } from './hooks/useForwarding';
import { usePendingSubmission } from './hooks/usePendingSubmission';
import { usePhoneVerification } from './hooks/usePhoneVerification';
import { useReportAttachments } from './hooks/useReportAttachments';
import { useReportDraft, type ReportStep } from './hooks/useReportDraft';
import { useSelectedLamp } from './hooks/useSelectedLamp';
import { useSubmitReport } from './hooks/useSubmitReport';
import styles from './ReportForm.module.css';
import fields from './fields.module.css';

const FAULT_STEP_FIELDS = ['detailDescription', 'faultType', 'otherFaultText', 'phone'] as const;

interface ReportFormProps {
  draftId: string;
  lightPointId: number;
  storedDraft: StoredReportDraft | null;
}

export function ReportForm({ draftId, lightPointId, storedDraft }: ReportFormProps) {
  const { search } = useLocation();
  const forwarding = useForwarding();
  const { locale, messages } = forwarding;
  const { form: t } = messages;
  const [step, setStep] = useState<ReportStep>(() => getReportDraftStep(search) ?? storedDraft?.step ?? 1);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const focusField = useFocusAfterRender();

  const resolver = useMemo(() => zodResolver(createReportFormSchema(messages)), [messages]);
  const form = useForm<ReportFormValues>({ resolver, defaultValues: storedDraft?.formValues ?? EMPTY_REPORT_FORM });
  const {
    handleSubmit,
    watch,
    setValue,
    clearErrors,
    trigger,
    formState: { errors, isSubmitting },
  } = form;
  const values = watch();

  const lamp = useSelectedLamp(lightPointId);
  const submission = usePendingSubmission(storedDraft);
  const { pending } = submission;
  const draft = useReportDraft({ draftId, lightPointId, storedDraft, form, step, pending });
  const attachments = useReportAttachments({ draft, storedDraft, messages, focusField });
  const verification = useEmailVerification({
    draftId,
    form,
    locale,
    messages,
    onVerified: useCallback(() => setStep(3), []),
    onLost: useCallback(() => setStep(2), []),
  });
  const phoneVerification = usePhoneVerification({
    draftId,
    form,
    locale,
    messages,
    onLost: useCallback(() => setStep(1), []),
  });
  const lastStep = verification.enabled ? 3 : 2;
  const {
    submit,
    finishConfirmed,
    error: submitError,
    clearError,
  } = useSubmitReport({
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
  });

  useEffect(() => {
    clearErrors();
  }, [locale, clearErrors]);

  const consentIsOutdated = forwarding.forwarding && values.consent && !forwarding.agreed && !pending;
  useEffect(() => {
    if (consentIsOutdated) setValue('consent', false);
  }, [consentIsOutdated, setValue]);

  // The summary step exists only with a verified e-mail, also when it was opened by its address.
  const summaryIsClosed = step === 3 && !pending && verification.enabled !== null && !verification.verified;
  useEffect(() => {
    if (summaryIsClosed) setStep(2);
  }, [summaryIsClosed]);

  const goToContactStep = async () => {
    clearError();
    attachments.clearError();
    if (!(await trigger(FAULT_STEP_FIELDS, { shouldFocus: true }))) return;
    if (phoneVerification.enabled === true) {
      const proof = phoneVerification.checkProof();
      if (proof === 'missing') {
        phoneVerification.setError(t.phoneVerificationRequired);
        return;
      }
      if (proof === 'expired') {
        phoneVerification.dropToken();
        phoneVerification.setError(t.emailVerificationExpired);
        return;
      }
    }
    setStep(2);
  };

  const goBack = () => {
    clearError();
    setStep(step === 3 ? 2 : 1);
  };

  const goToSummaryStep = () => {
    if (verification.checkProof() === 'expired') {
      verification.dropToken();
      verification.setError(t.emailVerificationExpired);
      return;
    }
    clearError();
    verification.setError(null);
    setStep(3);
  };

  /** Without e-mail verification there is no third step, so the summary opens over the form. */
  const reviewOrSubmit = (checked: ReportFormValues) => {
    if (pending || step !== 2 || verification.enabled !== false) return submit(checked);
    clearError();
    setSummaryOpen(true);
  };

  /** Step 2 can be opened by its address; the fields that are missing are then on step 1. */
  const showStepWithErrors = (invalid: FieldErrors<ReportFormValues>) => {
    const firstMissing = FAULT_STEP_FIELDS.find((field) => invalid[field]);
    if (!firstMissing) return;
    focusField(firstMissing);
    setStep(1);
  };

  const summary = {
    messages,
    values,
    lamp: lamp.inventoryNumber ?? `#${lightPointId}`,
    fileNames: attachments.files.map((file) => file.name),
  };

  return (
    <section className={styles.section}>
      <header className={styles.pageHeader}>
        <h1 className={styles.heading}>{t.title}</h1>
        <p className={styles.stepIndicator}>{t.step(step, lastStep)}</p>
        <p className={styles.headerHint}>{t.destinationHint}</p>
        <p className={fields.hint} role="note">
          {t.draftStorageNotice}
        </p>
        {draft.storageFailed && (
          <p className={fields.error} role="alert">
            {t.draftStorageFailed}
          </p>
        )}
        <p className={styles.headerHint}>{t.languageFieldLabel}</p>
      </header>

      <form className={styles.form} onSubmit={handleSubmit(reviewOrSubmit, showStepWithErrors)} noValidate>
        <fieldset className={styles.submissionFields} disabled={isSubmitting || pending !== null}>
          {(Object.keys(errors).length > 0 || attachments.error) && (
            <p className={styles.errorSummary} role="alert" aria-live="assertive" aria-atomic="true">
              {t.errorSummary}
            </p>
          )}
          {pending ? (
            <p className={styles.backToMapLink} aria-disabled="true">
              ← {t.backToMap}
            </p>
          ) : (
            <Link to="/map" className={styles.backToMapLink}>
              ← {t.backToMap}
            </Link>
          )}

          {step === 1 && (
            <FaultStep form={form} messages={messages} lamp={lamp} phoneVerification={phoneVerification} />
          )}
          {step === 2 && (
            <ContactStep form={form} messages={messages} attachments={attachments} verification={verification} />
          )}
          {step !== 1 && <ConsentBlock form={form} messages={messages} onChange={forwarding.agree} />}
        </fieldset>

        {!isSubmitting && <PendingNotice submission={submission} messages={messages} email={values.email} />}

        {step === 2 && verification.enabled === null && !verification.statusFailed && (
          <p className={fields.status} role="status" aria-live="polite">
            {t.emailVerificationChecking}
          </p>
        )}
        {step === 3 && verification.enabled && (
          <fieldset className={fields.fieldset}>
            <legend>{t.reviewTitle}</legend>
            <ReportSummary {...summary} emailLabel={t.reviewEmail} />
            {verification.expired && (
              <p className={fields.error} role="alert">
                {t.emailVerificationExpired}
              </p>
            )}
          </fieldset>
        )}
        {(verification.statusFailed || phoneVerification.statusFailed) && (
          <p className={fields.error} role="alert">
            {t.emailVerificationStatusUnavailable}
          </p>
        )}
        {submitError && (
          <p className={fields.error} role="alert">
            {submitError}
          </p>
        )}

        <FormActions
          messages={messages}
          step={step}
          submitting={isSubmitting}
          complete={values.consent && attachments.complete}
          verification={verification}
          submission={submission}
          onBack={goBack}
          onNext={() => void goToContactStep()}
          onReview={goToSummaryStep}
          onConfirmed={() => void finishConfirmed()}
        />
        {summaryOpen && (
          <ReportSummaryDialog
            {...summary}
            emailLabel={t.emailLabel}
            onEdit={() => setSummaryOpen(false)}
            onSend={() => {
              setSummaryOpen(false);
              void handleSubmit(submit, showStepWithErrors)();
            }}
          />
        )}
      </form>
    </section>
  );
}
