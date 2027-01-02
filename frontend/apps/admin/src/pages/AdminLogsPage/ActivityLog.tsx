import type { Column } from '@admin/components/DataTable/DataTable';
import { adminApi } from '@admin/services/adminApi';
import type { AdminActivityLog } from '@admin/types/admin';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';
import { PagedLog, type LogPaging } from './PagedLog';

const ACTION_LABELS: Record<string, string> = {
  login: 'Prihlásenie',
  logout: 'Odhlásenie',
  admin_created: 'Vytvorenie administrátorského účtu',
  admin_password_changed: 'Zmena hesla účtu',
  admin_deleted: 'Zmazanie účtu',
  first_admin_password_reset: 'Obnovenie hesla na serveri',
  bootstrap_admin_created: 'Vytvorenie prvého administrátora',
  light_point_created: 'Pridanie svetelného bodu',
  light_point_updated: 'Úprava svetelného bodu',
  light_point_deleted: 'Zmazanie svetelného bodu',
  import_confirmed: 'Spustenie hromadného importu',
  email_verification_changed: 'Zmena overenia e-mailu',
  phone_verification_changed: 'Zmena overenia telefónu',
  ausemio_forwarding_enabled: 'Zapnutie odosielania do AUSEMIO',
  ausemio_forwarding_disabled: 'Vypnutie odosielania do AUSEMIO',
};

/** Done by a command on the server, so no signed-in admin stands behind them. */
const SERVER_ACTIONS = ['bootstrap_admin_created', 'first_admin_password_reset'];

function adminName({ admin_username, action }: AdminActivityLog): string {
  return admin_username ?? (SERVER_ACTIONS.includes(action) ? 'Správca servera' : 'Neznámy účet');
}

function targetLabel({ entity_type, entity_id, entity_name }: AdminActivityLog): string {
  if (entity_type === 'light_point' && entity_id !== null) {
    return entity_name ? `Svetelný bod #${entity_id} · ${entity_name}` : `Svetelný bod #${entity_id}`;
  }
  if (entity_type === 'import_batch' && entity_id !== null) {
    return entity_name ? `Import #${entity_id} · ${entity_name}` : `Import #${entity_id}`;
  }
  if (entity_type === 'app_setting') return 'Nastavenia aplikácie';
  if (entity_name) return `Účet ${entity_name}`;
  if (entity_type === 'admin' && entity_id !== null) return `Účet #${entity_id}`;
  return '—';
}

const COLUMNS: ReadonlyArray<Column<AdminActivityLog>> = [
  { label: 'Čas', cell: (log) => formatOperatorDateTime(log.created_at) },
  { label: 'Administrátor', cell: adminName },
  { label: 'Akcia', cell: (log) => ACTION_LABELS[log.action] ?? log.action },
  { label: 'Objekt zmeny', cell: targetLabel },
];

const load = (range: { page: number; limit: number }) => adminApi.getActivityLogs(range);

export function ActivityLog({ paging }: { paging: LogPaging }) {
  return (
    <PagedLog load={load} columns={COLUMNS} empty="Zatiaľ nie sú zaznamenané žiadne admin aktivity." paging={paging} />
  );
}
