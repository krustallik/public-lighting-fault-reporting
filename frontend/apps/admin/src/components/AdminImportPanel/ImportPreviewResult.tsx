import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import shared from '@admin/styles/adminShared.module.css';
import type { ImportPreview } from '@admin/types/admin';
import { importActionLabel } from '@admin/utils/importLabels';
import styles from './AdminImportPanel.module.css';
import { ImportCounts } from './ImportCounts';
import { describeDetection } from './importFile';
import type { ImportPreviewState } from './useImportPreview';

const COLUMNS: ReadonlyArray<Column<ImportPreview['results'][number]>> = [
  { label: 'Riadok', sortKey: 'rowIndex', cell: (row) => row.rowIndex },
  { label: 'Číslo stožiara', sortKey: 'inventoryNumber', cell: (row) => row.inventoryNumber || '—' },
  { label: 'Akcia', sortKey: 'action', cell: (row) => importActionLabel(row.action) },
  { label: 'Správa', sortKey: 'message', cell: (row) => row.message ?? '—' },
];

/** What the import would do, and its confirmation. Nothing is written to the inventory before that. */
export function ImportPreviewResult({ state }: { state: ImportPreviewState }) {
  const { preview, detected, file, loading, page, sort } = state;
  if (!preview) return null;
  const { summary } = preview;
  return (
    <div className={styles.result}>
      <h3>Náhľad: {preview.filename}</h3>
      {detected && (
        <p className={shared.muted}>
          Rozpoznané: {describeDetection(detected)}{' '}
          <button
            type="button"
            className={shared.linkButton}
            disabled={loading || !file}
            onClick={() =>
              state.askForColumns({
                columns: detected.columns,
                sample: [],
                mapping: detected.mapping,
                numberOnly: detected.format === 'geojson',
              })
            }
          >
            Zmeniť stĺpce
          </button>
        </p>
      )}
      <ImportCounts
        items={[
          { label: 'Riadkov', count: preview.totalRows },
          { label: 'Nové', count: summary.toCreate },
          { label: 'Na aktualizáciu', count: summary.toUpdate },
          { label: 'Nezmenené', count: summary.unchanged },
          { label: 'Preskočené', count: summary.skipped },
          { label: 'Chyby', count: summary.errors, bad: true },
        ]}
      />
      <ImportConfirmation state={state} summary={summary} />
      <div className={styles.previewRows}>
        <DataTable
          columns={COLUMNS}
          rows={preview.results}
          rowKey={(row) => row.rowIndex}
          sort={{ ...sort, disabled: loading }}
        />
        {preview.results.length === 0 && <p className={shared.muted}>Náhľad neobsahuje žiadne riadky.</p>}
        <AdminPagination
          page={page}
          totalPages={preview.pagination.totalPages}
          totalRecords={preview.totalRows}
          disabled={loading}
          onPageChange={state.choosePage}
        />
      </div>
    </div>
  );
}

function ImportConfirmation({ state, summary }: { state: ImportPreviewState; summary: ImportPreview['summary'] }) {
  const { allowUpdate, setAllowUpdate, loading, confirm } = state;
  const { toCreate, toUpdate, errors } = summary;
  const updated = allowUpdate ? toUpdate : 0;
  const nothingToImport = toCreate + updated === 0;
  return (
    <>
      <label className={shared.checkboxRow}>
        <input
          type="checkbox"
          checked={updated > 0}
          disabled={toUpdate === 0}
          onChange={(event) => setAllowUpdate(event.target.checked)}
        />
        <span>Aktualizovať existujúce svetelné body s rovnakým číslom stožiara ({toUpdate})</span>
      </label>
      <p className={shared.muted}>
        {toUpdate === 0
          ? 'V tomto súbore sa poloha žiadneho existujúceho bodu nelíši.'
          : 'Predvolene je aktualizácia vypnutá a existujúce body sa nezmenia. Ak ju zapnete, prepíše sa im poloha zo súboru.'}
      </p>
      <div className={styles.confirm}>
        {nothingToImport ? (
          <p className={shared.muted} role="status">
            {toUpdate > 0
              ? 'Nové body v súbore nie sú. Ak chcete prepísať polohu existujúcich, zapnite aktualizáciu.'
              : 'Nie je čo importovať: všetky riadky už v evidencii existujú alebo sú preskočené či chybné.'}
          </p>
        ) : (
          <p className={shared.muted}>
            Po potvrdení sa nové body vytvoria ({toCreate}) a existujúce aktualizujú ({updated}).
            {errors > 0 && ` Chybné riadky (${errors}) sa nenaimportujú.`}
          </p>
        )}
        <button
          type="button"
          className={shared.button}
          disabled={loading || nothingToImport}
          onClick={() => void confirm()}
        >
          Potvrdiť import
        </button>
      </div>
    </>
  );
}
