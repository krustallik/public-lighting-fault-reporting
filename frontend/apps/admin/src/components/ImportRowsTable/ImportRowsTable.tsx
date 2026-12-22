import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import type { ImportBatchRow } from '@admin/types/admin';
import { importOutcomeLabel } from '@admin/utils/importLabels';

const COLUMNS: ReadonlyArray<Column<ImportBatchRow>> = [
  { label: 'Riadok', cell: (row) => row.source_row_number },
  { label: 'Číslo stožiara', cell: (row) => row.inventory_number ?? '—' },
  { label: 'Výsledok', cell: (row) => importOutcomeLabel(row.outcome) },
  {
    label: 'Dôvod',
    cell: (row) => row.safe_reason ?? (row.outcome === 'failed' ? 'Riadok sa nepodarilo spracovať' : '—'),
  },
];

/** Rows of an imported file with what happened to each of them. */
export function ImportRowsTable({ rows }: { rows: readonly ImportBatchRow[] }) {
  return <DataTable columns={COLUMNS} rows={rows} rowKey={(row) => row.source_row_number} />;
}
