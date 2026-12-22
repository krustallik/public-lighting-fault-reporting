import { useState } from 'react';
import { DataTable } from '@admin/components/DataTable/DataTable';
import type { ImportColumnMapping } from '@admin/types/admin';
import shared from '@admin/styles/adminShared.module.css';
import styles from './AdminImportPanel.module.css';

export interface ColumnQuestion {
  columns: string[];
  /** First rows of the file, in column order; empty when only changing a recognised choice. */
  sample: string[][];
  /** Current choice; -1 means nothing chosen. */
  mapping: ImportColumnMapping;
  /** GeoJSON takes the position from the geometry, so only the number column is asked for. */
  numberOnly: boolean;
}

const FIELDS: Array<{ key: keyof ImportColumnMapping; label: string }> = [
  { key: 'number', label: 'Číslo stožiara' },
  { key: 'latitude', label: 'Zemepisná šírka' },
  { key: 'longitude', label: 'Zemepisná dĺžka' },
];

interface Props {
  question: ColumnQuestion;
  disabled: boolean;
  onApply: (mapping: ImportColumnMapping) => void;
}

export function ImportColumnPicker({ question, disabled, onApply }: Props) {
  const [mapping, setMapping] = useState(question.mapping);
  const fields = question.numberOnly ? FIELDS.slice(0, 1) : FIELDS;
  const chosen = fields.map((field) => mapping[field.key]);
  const ready = chosen.every((index) => index >= 0) && new Set(chosen).size === chosen.length;
  // With many columns the sample shows only the chosen ones once all are picked.
  const shown = ready && question.columns.length > 8 ? chosen : question.columns.map((_name, index) => index);

  return (
    <div className={styles.result}>
      <h3>Vyberte stĺpce</h3>
      <div className={styles.columnPicker}>
        {fields.map((field) => (
          <label key={field.key} className={shared.selectField}>
            {field.label}
            <select
              value={mapping[field.key]}
              disabled={disabled}
              onChange={(event) => setMapping({ ...mapping, [field.key]: Number(event.target.value) })}
            >
              <option value={-1}>— vyberte —</option>
              {question.columns.map((name, index) => (
                <option key={index} value={index}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {question.sample.length > 0 && (
        <div className={styles.sampleRows}>
          <DataTable
            columns={shown.map((index) => ({
              label: question.columns[index],
              cell: (row: string[]) => row[index] ?? '',
            }))}
            rows={question.sample}
            rowKey={(row) => question.sample.indexOf(row)}
          />
        </div>
      )}
      <div className={shared.actions}>
        <button type="button" className={shared.button} disabled={disabled || !ready} onClick={() => onApply(mapping)}>
          Zobraziť náhľad s týmito stĺpcami
        </button>
      </div>
    </div>
  );
}
