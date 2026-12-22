import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { SelectedLampState } from '../hooks/useSelectedLamp';
import styles from '../fields.module.css';

export function SelectedLamp({
  lamp,
  messages: { form: t },
}: {
  lamp: SelectedLampState;
  messages: ReportFormMessages;
}) {
  return (
    <div className={`${styles.field} ${styles.selectedLamp}`} data-testid="selected-lamp">
      <p className={styles.readOnlyLabel}>{t.selectedLampLabel}</p>
      {lamp.inventoryNumber ? (
        <p>
          <strong>{lamp.inventoryNumber}</strong>
        </p>
      ) : (
        <p className={styles.hint} role="status">
          {lamp.lookupFailed ? t.selectedLampLookupFailed : t.selectedLampLoading}
        </p>
      )}
      <p className={styles.hint}>{t.selectedLampHint}</p>
    </div>
  );
}
