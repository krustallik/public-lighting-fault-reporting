import type { ChangeEvent } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { KOSICE_PRIVACY_POLICY_URL } from '@/config/externalLinks';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { ReportFormValues } from '@/schemas/reportSchema';
import { errorAttributes, FieldError } from './FieldError';
import styles from './ConsentBlock.module.css';

interface ConsentBlockProps {
  form: UseFormReturn<ReportFormValues>;
  messages: ReportFormMessages;
  onChange: (checked: boolean) => void;
}

export function ConsentBlock({ form, messages: { form: t }, onChange }: ConsentBlockProps) {
  const error = form.formState.errors.consent;
  return (
    <div className={styles.block}>
      <label className={styles.label}>
        <input
          id="consent"
          type="checkbox"
          {...errorAttributes('consent', error)}
          {...form.register('consent', {
            onChange: (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.checked),
          })}
        />
        <span>{t.consentCheckbox}</span>
      </label>
      <p className={styles.note}>
        <a href={KOSICE_PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer" className={styles.link}>
          {t.consentPrivacyLink}
        </a>
      </p>
      <p className={styles.note}>{t.dataNotice}</p>
      <FieldError field="consent" message={error?.message} />
    </div>
  );
}
