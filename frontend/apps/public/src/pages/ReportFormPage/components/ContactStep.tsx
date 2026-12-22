import type { ChangeEvent } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { ReportFormValues } from '@/schemas/reportSchema';
import type { EmailVerification } from '../hooks/useEmailVerification';
import type { ReportAttachments } from '../hooks/useReportAttachments';
import styles from '../fields.module.css';
import { AttachmentsField } from './AttachmentsField';
import { EmailVerificationFields } from './EmailVerificationFields';
import { errorAttributes, FieldError } from './FieldError';

interface ContactStepProps {
  form: UseFormReturn<ReportFormValues>;
  messages: ReportFormMessages;
  attachments: ReportAttachments;
  verification: EmailVerification;
}

/** Step 2: photos and the e-mail, with its verification when the server asks for it. */
export function ContactStep({ form, messages, attachments, verification }: ContactStepProps) {
  const {
    register,
    formState: { errors },
  } = form;
  const { form: t } = messages;
  return (
    <>
      <AttachmentsField attachments={attachments} messages={messages} />
      <fieldset className={styles.fieldset}>
        <legend>{t.contactLegend}</legend>
        <div className={styles.field}>
          <label htmlFor="email">{t.emailLabel} *</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            aria-required="true"
            {...errorAttributes('email', errors.email)}
            {...register('email', {
              onChange: (event: ChangeEvent<HTMLInputElement>) => verification.emailChanged(event.target.value),
            })}
          />
          <FieldError field="email" message={errors.email?.message} />
        </div>
      </fieldset>
      {verification.enabled && <EmailVerificationFields verification={verification} messages={messages} />}
    </>
  );
}
