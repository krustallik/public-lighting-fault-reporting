import { useLayoutEffect, useRef } from 'react';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { shouldShowOtherFault, type ReportFormValues } from '@/schemas/reportSchema';
import { normalizePhone } from '@/utils/phone';
import styles from './ReportSummary.module.css';

interface ReportSummaryProps {
  messages: ReportFormMessages;
  values: ReportFormValues;
  lamp: string;
  fileNames: string[];
  emailLabel: string;
}

/** Everything the resident filled in, so that a typing mistake is noticed before the report is sent. */
export function ReportSummary({ messages, values, lamp, fileNames, emailLabel }: ReportSummaryProps) {
  const { form: t, faultTypes } = messages;
  const fault = faultTypes[values.faultType as keyof typeof faultTypes] ?? '';
  const otherFault = shouldShowOtherFault(values.faultType) ? values.otherFaultText?.trim() : '';
  const rows = [
    [t.reviewLocation, lamp],
    [t.reviewFaultType, otherFault ? `${fault}: ${otherFault}` : fault],
    [t.reviewDescription, values.detailDescription?.trim()],
    [t.reviewAttachments, fileNames.join(', ') || t.reviewNoAttachments],
    [emailLabel, values.email.trim()],
    [t.reviewPhone, normalizePhone(values.phone) ?? values.phone],
  ];
  return (
    <dl className={styles.list}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || t.reviewEmpty}</dd>
        </div>
      ))}
    </dl>
  );
}

interface ReportSummaryDialogProps extends ReportSummaryProps {
  onEdit: () => void;
  onSend: () => void;
}

export function ReportSummaryDialog({ onEdit, onSend, ...summary }: ReportSummaryDialogProps) {
  const { form: t } = summary.messages;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // A layout effect, so that closing still finds the dialog in the page and gives the focus back.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    heading.current?.focus();
    return () => element.close?.();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="report-summary-title"
      onCancel={(event) => {
        event.preventDefault();
        onEdit();
      }}
    >
      <h2 id="report-summary-title" ref={heading} tabIndex={-1}>
        {t.reviewTitle}
      </h2>
      <p className={styles.hint}>{t.reviewCheckHint}</p>
      <ReportSummary {...summary} />
      <div className={styles.actions}>
        <button type="button" className={styles.edit} onClick={onEdit}>
          {t.reviewEdit}
        </button>
        <button type="button" className={styles.send} onClick={onSend}>
          {t.submit}
        </button>
      </div>
    </dialog>
  );
}
