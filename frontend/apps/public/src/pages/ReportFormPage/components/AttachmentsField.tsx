import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import type { ReportAttachments } from '../hooks/useReportAttachments';
import styles from '../fields.module.css';
import { errorAttributes, FieldError } from './FieldError';

interface AttachmentsFieldProps {
  attachments: ReportAttachments;
  messages: ReportFormMessages;
}

export function AttachmentsField({ attachments, messages: { form: t } }: AttachmentsFieldProps) {
  const { files, ready, saving, saveFailed, error, choose } = attachments;
  return (
    <div className={styles.field}>
      <label htmlFor="files">{t.attachmentsLabel}</label>
      <input id="files" type="file" multiple disabled={!ready} {...errorAttributes('files', error)} onChange={choose} />
      <p className={styles.hint}>{t.attachmentsHint}</p>
      {!ready && (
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
            <li key={`${file.name}-${file.size}-${file.lastModified}`}>
              {file.name} ({Math.round(file.size / 1024)} KB)
            </li>
          ))}
        </ul>
      )}
      <FieldError field="files" message={error} />
    </div>
  );
}
