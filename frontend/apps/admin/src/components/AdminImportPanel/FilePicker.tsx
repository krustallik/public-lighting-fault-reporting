import { useState, type DragEvent } from 'react';
import shared from '@admin/styles/adminShared.module.css';
import styles from './AdminImportPanel.module.css';
import { formatFileSize } from './importFile';

interface FilePickerProps {
  file: File | null;
  busy: boolean;
  onChoose: (file: File | null) => void;
  onPreview: () => void;
}

export function FilePicker({ file, busy, onChoose, onPreview }: FilePickerProps) {
  const [dragging, setDragging] = useState(false);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!busy) onChoose(event.dataTransfer.files[0] ?? null);
  };

  return (
    <div className={styles.fileRow}>
      <input
        id="file"
        className={styles.fileInput}
        type="file"
        aria-label="Súbor"
        disabled={busy}
        accept=".csv,.tsv,.txt,.json,.geojson,application/json,text/csv"
        // Without this, choosing the same file again (after editing it) does nothing.
        onClick={(event) => {
          event.currentTarget.value = '';
        }}
        onChange={(event) => onChoose(event.target.files?.[0] ?? null)}
      />
      <label
        htmlFor="file"
        className={`${styles.dropzone} ${dragging ? styles.dropzoneActive : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <strong>{file ? file.name : 'Vyberte alebo pretiahnite súbor'}</strong>
        <span>{file ? formatFileSize(file.size) : 'CSV, JSON alebo GeoJSON'}</span>
      </label>
      <button type="button" className={shared.button} disabled={!file || busy} onClick={onPreview}>
        {busy ? 'Spracovávam…' : 'Náhľad importu'}
      </button>
    </div>
  );
}
