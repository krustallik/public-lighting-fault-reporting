import { Link } from 'react-router-dom';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { ImportRowsTable } from '@admin/components/ImportRowsTable/ImportRowsTable';
import { adminPath } from '@admin/config/adminRoutes';
import shared from '@admin/styles/adminShared.module.css';
import { importStatusLabel } from '@admin/utils/importLabels';
import styles from './AdminImportPanel.module.css';
import { ImportCounts } from './ImportCounts';
import type { ImportBatchState } from './useImportBatch';

export function ImportBatchResult({ state, onClose }: { state: ImportBatchState; onClose: () => void }) {
  const { batch, counts, rows, page, totalPages, totalRows, choosePage } = state;
  if (!batch) return null;
  return (
    <div className={styles.result}>
      <div className={`${shared.cardHeader} ${styles.resultHeader}`}>
        <h3 aria-live="polite">
          Dávka #{batch.id}: {importStatusLabel(batch.status)}
        </h3>
        <button type="button" className={shared.buttonSecondary} onClick={onClose}>
          Zavrieť výsledok
        </button>
      </div>
      <ImportCounts items={counts} />
      {rows.length > 0 && (
        <div className={styles.rows}>
          <ImportRowsTable rows={rows} />
          <AdminPagination
            page={page}
            totalPages={totalPages}
            totalRecords={totalRows}
            label="Stránkovanie výsledku importu"
            onPageChange={choosePage}
          />
        </div>
      )}
      <Link to={`${adminPath('logs')}?tab=imports`}>Otvoriť históriu importov</Link>
    </div>
  );
}
