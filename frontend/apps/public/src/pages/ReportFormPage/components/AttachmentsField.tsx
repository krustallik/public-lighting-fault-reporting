import { REPORT_FILE_TYPES } from '@/config/ausemioForm';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import { fileKey, type ReportAttachments } from '../hooks/useReportAttachments';
import styles from '../fields.module.css';
import { errorAttributes, FieldError } from './FieldError';

interface AttachmentsFieldProps {
  attachments: ReportAttachments;
  messages: ReportFormMessages;
}

export function AttachmentsField({ attachments, messages: { form: t } }: AttachmentsFieldProps) {
  const { files, restoring, saving, saveFailed, error, choose, remove } = attachments;
  return (
    <div className={styles.field}>
      <label htmlFor="files">{t.attachmentsLabel}</label>
      <input
        id="files"
        type="file"
        multiple
        accept={REPORT_FILE_TYPES}
        disabled={restoring}
        {...errorAttributes('files', error, 'files-hint')}
        onChange={choose}
      />
      <p className={styles.hint} id="files-hint">
        {t.attachmentsHint}
      </p>
      {(restoring || saving) && (
        <p className={styles.hint} role="status">
          {saving ? t.attachmentsSaving : t.attachmentsRestoring}
        </p>
      )}
      {saveFailed && (
        <p className={styles.error} role="alert">
          {t.attachmentsSaveFailed}
        </p>
      )}
      {files.length > 0 && (
        <ul className={styles.fileList}>
          {files.map((file) => (
            <li key={fileKey(file)}>
              {file.name} ({Math.ceil(file.size / 1024)} KB)
              <button
                type="button"
                aria-label={t.removeAttachment(file.name)}
                title={t.removeAttachment(file.name)}
                disabled={restoring}
                onClick={() => remove(file)}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <FieldError field="files" message={error} />
    </div>
  );
}
