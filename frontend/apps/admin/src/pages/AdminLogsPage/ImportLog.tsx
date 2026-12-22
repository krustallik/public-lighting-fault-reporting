import type { Column } from '@admin/components/DataTable/DataTable';
import { adminApi } from '@admin/services/adminApi';
import shared from '@admin/styles/adminShared.module.css';
import type { ImportBatchLog } from '@admin/types/admin';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';
import styles from './AdminLogsPage.module.css';
import { PagedLog, type LogPaging } from './PagedLog';

const STATUS_LABELS: Record<string, string> = {
  preview: 'Iba náhľad',
  queued: 'Vo fronte',
  processing: 'Spracúva sa',
  completed: 'Dokončený',
  completed_with_errors: 'Dokončený s chybami',
  failed: 'Zlyhal',
  system_failed: 'Zlyhal na serveri',
};

const COLUMNS: ReadonlyArray<Column<ImportBatchLog>> = [
  { label: 'Čas', cell: (batch) => formatOperatorDateTime(batch.created_at) },
  { label: 'Dávka', cell: (batch) => `#${batch.id}` },
  { label: 'Súbor', cell: (batch) => <span className={styles.fileName}>{batch.filename}</span> },
  { label: 'Administrátor', cell: (batch) => batch.uploaded_by_username ?? 'Neznámy účet' },
  { label: 'Vytvorené', cell: (batch) => batch.created_rows },
  { label: 'Upravené', cell: (batch) => batch.updated_rows },
  { label: 'Preskočené', cell: (batch) => batch.skipped_rows },
  { label: 'Chyby', cell: (batch) => batch.failed_rows },
  { label: 'Stav', cell: (batch) => STATUS_LABELS[batch.status] ?? batch.status },
];

const load = (range: { page: number; limit: number }) => adminApi.getImportBatches(range);

export function ImportLog({ paging, onOpen }: { paging: LogPaging; onOpen: (batchId: number) => void }) {
  const detail: Column<ImportBatchLog> = {
    label: 'Detail',
    actions: true,
    cell: (batch) => (
      <button type="button" className={shared.linkButton} onClick={() => onOpen(batch.id)}>
        Zobraziť riadky
      </button>
    ),
  };
  return (
    <PagedLog
      load={load}
      columns={[...COLUMNS, detail]}
      empty="Zatiaľ nie sú zaznamenané žiadne importy."
      paging={paging}
    />
  );
}
