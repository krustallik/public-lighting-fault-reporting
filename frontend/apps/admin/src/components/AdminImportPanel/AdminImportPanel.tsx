import type { ReactNode } from 'react';
import shared from '@admin/styles/adminShared.module.css';
import styles from './AdminImportPanel.module.css';
import { FilePicker } from './FilePicker';
import { FormatExamples } from './FormatExamples';
import { ImportBatchResult } from './ImportBatchResult';
import { ImportColumnPicker } from './ImportColumnPicker';
import { ImportPreviewResult } from './ImportPreviewResult';
import { useImportBatch } from './useImportBatch';
import { useImportPreview } from './useImportPreview';

interface AdminImportPanelProps {
  /** Extra controls shown on the right of the panel heading (for example the export menu). */
  actions?: ReactNode;
  /** Called once an import has finished, so counts elsewhere can be read again. */
  onImported?: () => void;
}

/** Import of lamps in three steps: a file, a preview of what would change, and the result. */
export function AdminImportPanel({ actions, onImported }: AdminImportPanelProps) {
  const preview = useImportPreview();
  const { file, columnQuestion, loading, error, success, setError, setSuccess, loadPreview } = preview;
  const batch = useImportBatch({ onImported, onError: setError });

  const closeBatch = () => {
    setSuccess(null);
    setError(null);
    batch.close();
  };

  return (
    <section className={`${shared.card} ${styles.panel}`} aria-labelledby="import-heading">
      <div className={shared.cardHeader}>
        <div>
          <h2 id="import-heading">Import svetelných bodov</h2>
          <p className={shared.muted}>
            Nahrajte súbor CSV, JSON alebo GeoJSON. Potrebné je číslo stožiara a súradnice (šírka a dĺžka).
          </p>
        </div>
        {actions}
      </div>

      <FilePicker file={file} busy={loading} onChoose={preview.chooseFile} onPreview={() => void loadPreview()} />
      <FormatExamples />

      {error && (
        <p className={shared.error} role="alert">
          {error}
        </p>
      )}
      {success && <p className={shared.success}>{success}</p>}
      {columnQuestion && (
        <ImportColumnPicker
          key={columnQuestion.columns.join('|')}
          question={columnQuestion}
          disabled={loading || !file}
          onApply={(mapping) => void loadPreview(mapping)}
        />
      )}
      {batch.batchId !== null && !batch.batch && error && (
        <button type="button" className={shared.buttonSecondary} onClick={closeBatch}>
          Zavrieť výsledok
        </button>
      )}
      <ImportBatchResult state={batch} onClose={closeBatch} />
      <ImportPreviewResult state={preview} />
    </section>
  );
}
