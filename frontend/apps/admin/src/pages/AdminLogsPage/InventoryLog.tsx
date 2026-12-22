import { Link } from 'react-router-dom';
import type { Column } from '@admin/components/DataTable/DataTable';
import { adminPath } from '@admin/config/adminRoutes';
import { adminApi } from '@admin/services/adminApi';
import type { InventoryAuditLog } from '@admin/types/admin';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';
import { PagedLog, type LogPaging } from './PagedLog';

const ACTION_LABELS: Record<string, string> = {
  create: 'Vytvorenie bodu',
  update: 'Úprava bodu',
  delete: 'Odstránenie bodu',
};

const COLUMNS: ReadonlyArray<Column<InventoryAuditLog>> = [
  { label: 'Čas', cell: (log) => formatOperatorDateTime(log.created_at) },
  { label: 'Administrátor', cell: (log) => log.admin_username ?? 'Neznámy účet' },
  { label: 'Akcia', cell: (log) => ACTION_LABELS[log.action] ?? 'Zmena inventára' },
  {
    label: 'Objekt zmeny',
    cell: (log) => (
      <Link to={adminPath('street-lights', log.entity_id)}>
        Bod #{log.entity_id} · {log.inventory_number}
      </Link>
    ),
  },
];

const load = (range: { page: number; limit: number }) => adminApi.getInventoryAuditLogs(range);

export function InventoryLog({ paging }: { paging: LogPaging }) {
  return <PagedLog load={load} columns={COLUMNS} empty="Zatiaľ nie sú zaznamenané zmeny inventára." paging={paging} />;
}
