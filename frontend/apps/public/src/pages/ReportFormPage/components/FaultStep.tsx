import type { ChangeEvent } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { AUSEMIO_FAULT_TYPE_CODES, AUSEMIO_FAULT_TYPE_OTHER } from '@/config/ausemioForm';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { shouldShowOtherFault, type ReportFormValues } from '@/schemas/reportSchema';
import { normalizePhone } from '@/utils/phone';
import type { PhoneVerification } from '../hooks/usePhoneVerification';
import type { SelectedLampState } from '../hooks/useSelectedLamp';
import styles from '../fields.module.css';
import { errorAttributes, FieldError } from './FieldError';
import { PhoneVerificationFields } from './PhoneVerificationFields';
import { SelectedLamp } from './SelectedLamp';

interface FaultStepProps {
  form: UseFormReturn<ReportFormValues>;
  messages: ReportFormMessages;
  lamp: SelectedLampState;
  phoneVerification: PhoneVerification;
}

/** Step 1: the lamp, what is wrong with it and a phone number. */
export function FaultStep({ form, messages, lamp, phoneVerification }: FaultStepProps) {
  const {
    register,
    setValue,
    trigger,
    watch,
    formState: { errors },
  } = form;
  const { form: t, faultTypes } = messages;
  const faultType = register('faultType', {
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      if (event.target.value !== AUSEMIO_FAULT_TYPE_OTHER) setValue('otherFaultText', '', { shouldDirty: true });
    },
  });
  const enteredPhone = watch('phone').trim();
  const understoodPhone = normalizePhone(enteredPhone);
  const phone = register('phone', {
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      phoneVerification.phoneChanged(event.target.value);
      if (errors.phone) void trigger('phone');
    },
  });

  return (
    <>
      <SelectedLamp lamp={lamp} messages={messages} />

      <div className={styles.field}>
        <label htmlFor="detailDescription">{t.detailLabel}</label>
        <textarea
          id="detailDescription"
          rows={3}
          {...errorAttributes('detailDescription', errors.detailDescription)}
          {...register('detailDescription')}
        />
        <FieldError field="detailDescription" message={errors.detailDescription?.message} />
      </div>

      <fieldset
        className={`${styles.fieldset} ${styles.radioFieldset}`}
        {...errorAttributes('faultType', errors.faultType)}
      >
        <legend>{t.faultTypeLabel} *</legend>
        <div className={styles.radioGroup}>
          {AUSEMIO_FAULT_TYPE_CODES.map((code) => (
            <label className={styles.radioOption} htmlFor={`faultType-${code}`} key={code}>
              <input
                id={`faultType-${code}`}
                type="radio"
                value={code}
                aria-invalid={Boolean(errors.faultType)}
                {...faultType}
              />
              <span>{faultTypes[code]}</span>
            </label>
          ))}
        </div>
        <FieldError field="faultType" message={errors.faultType?.message} />
      </fieldset>

      {shouldShowOtherFault(watch('faultType')) && (
        <div className={styles.field}>
          <label htmlFor="otherFaultText">{t.otherFaultLabel} *</label>
          <textarea
            id="otherFaultText"
            rows={3}
            aria-required="true"
            {...errorAttributes('otherFaultText', errors.otherFaultText)}
            {...register('otherFaultText')}
          />
          <FieldError field="otherFaultText" message={errors.otherFaultText?.message} />
        </div>
      )}

      <div className={styles.field}>
        <label htmlFor="phone">{t.phoneLabel} *</label>
        <input
          id="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          aria-required="true"
          {...errorAttributes('phone', errors.phone, 'phone-hint')}
          {...phone}
        />
        <p className={styles.hint} id="phone-hint">
          {t.phoneHint}
        </p>
        <p className={styles.status} role="status">
          {understoodPhone && understoodPhone !== enteredPhone ? t.phoneUnderstood(understoodPhone) : ''}
        </p>
        <FieldError field="phone" message={errors.phone?.message} />
      </div>
      {phoneVerification.enabled && <PhoneVerificationFields verification={phoneVerification} messages={messages} />}
    </>
  );
}
