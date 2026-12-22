import { Link } from 'react-router-dom';
import { adminPath } from '@admin/config/adminRoutes';
import styles from '@admin/styles/adminShared.module.css';
import type { FaultReportHistoryRow } from '@admin/types/admin';
import { faultTypeLabel } from '@admin/utils/faultTypeLabels';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';

function ReportPlace({ row }: { row: FaultReportHistoryRow }) {
  if (row.light_point_id !== null && row.inventory_number) {
    return <Link to={adminPath('street-lights', row.light_point_id)}>{row.inventory_number}</Link>;
  }
  if (row.light_point_id !== null) return <>Odstránený bod (ID {row.light_point_id})</>;
  if (row.latitude !== null && row.longitude !== null) return <>{row.latitude.toFixed(5)}, {row.longitude.toFixed(5)}</>;
  return <>Miesto zadané ručne</>;
}

function OperatorNote({ row }: { row: FaultReportHistoryRow }) {
  const notes = row.automatic_notes.join(' ');
  if (row.delivery_status === 'unconfirmed') {
    return <><strong>Mesto nepotvrdilo prijatie. Overte v AUSEMIO, kód {row.delivery_code}.</strong>{notes && ` ${notes}`}</>;
  }
  if (row.delivery_status === 'sent') return <>Odoslané do AUSEMIO, kód {row.delivery_code}.{notes && ` ${notes}`}</>;
  return <>{notes || '—'}</>;
}

/** Reports as the operator sees them; the pole number leads to the lamp. Times are Slovak local time. */
export function ReportsTable({ rows }: { rows: FaultReportHistoryRow[] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={`${styles.table} ${styles.stackTable}`}>
        <thead><tr><th>Čas</th><th className={styles.noWrap}>Svetelný bod</th><th>Typ poruchy</th><th>Poznámka pre operátora</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.id}>
            <td data-label="Čas" className={styles.noWrap}>{formatOperatorDateTime(row.submitted_at)}</td>
            <td data-label="Svetelný bod"><ReportPlace row={row} /></td>
            <td data-label="Typ poruchy">{faultTypeLabel(row.fault_type_code)}</td>
            <td data-label="Poznámka pre operátora"><OperatorNote row={row} /></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
