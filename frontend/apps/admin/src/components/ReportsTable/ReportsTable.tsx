import { Link } from 'react-router-dom';
import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import { adminPath } from '@admin/config/adminRoutes';
import type { FaultReportHistoryRow } from '@admin/types/admin';
import { faultTypeLabel } from '@admin/utils/faultTypeLabels';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';

function ReportPlace({ row }: { row: FaultReportHistoryRow }) {
  if (row.light_point_id !== null && row.inventory_number) {
    return <Link to={adminPath('street-lights', row.light_point_id)}>{row.inventory_number}</Link>;
  }
  if (row.light_point_id !== null) return <>Odstránený bod (ID {row.light_point_id})</>;
  if (row.latitude !== null && row.longitude !== null)
    return (
      <>
        {row.latitude.toFixed(5)}, {row.longitude.toFixed(5)}
      </>
    );
  return <>Miesto zadané ručne</>;
}

function OperatorNote({ row }: { row: FaultReportHistoryRow }) {
  const notes = row.automatic_notes.join(' ');
  if (row.delivery_status === 'unconfirmed') {
    return (
      <>
        <strong>Mesto nepotvrdilo prijatie. Overte v AUSEMIO, kód {row.delivery_code}.</strong>
        {notes && ` ${notes}`}
      </>
    );
  }
  if (row.delivery_status === 'sent')
    return (
      <>
        Odoslané do AUSEMIO, kód {row.delivery_code}.{notes && ` ${notes}`}
      </>
    );
  return <>{notes || '—'}</>;
}

const COLUMNS: ReadonlyArray<Column<FaultReportHistoryRow>> = [
  { label: 'Čas', noWrap: 'cells', cell: (row) => formatOperatorDateTime(row.submitted_at) },
  { label: 'Svetelný bod', noWrap: 'header', cell: (row) => <ReportPlace row={row} /> },
  { label: 'Typ poruchy', cell: (row) => faultTypeLabel(row.fault_type_code) },
  { label: 'Poznámka pre operátora', cell: (row) => <OperatorNote row={row} /> },
];

/** Reports as the operator sees them; the pole number leads to the lamp. Times are Slovak local time. */
export function ReportsTable({ rows }: { rows: FaultReportHistoryRow[] }) {
  return <DataTable columns={COLUMNS} rows={rows} rowKey={(row) => row.id} />;
}
