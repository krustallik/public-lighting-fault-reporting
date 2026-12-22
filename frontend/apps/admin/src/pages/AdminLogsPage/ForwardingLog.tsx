import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import { RequestError } from '@admin/components/RequestError/RequestError';
import { useAdminRequest } from '@admin/hooks/useAdminRequest';
import { adminApi } from '@admin/services/adminApi';
import styles from '@admin/styles/adminShared.module.css';
import type { IntegrationLog } from '@admin/types/admin';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';

const STATUS_LABELS: Record<string, string> = { sent: 'Odoslané', failed: 'Neodoslané', unconfirmed: 'Nepotvrdené' };

/** The log keeps the technical cause; the operator needs to know whose turn it is. */
function reason({ status, error_message: cause }: IntegrationLog): string {
  if (status === 'unconfirmed') {
    return 'Mesto prijatie nepotvrdilo. Overte hlásenie v AUSEMIO podľa kódu, ktorý je pri ňom v časti Hlásenia.';
  }
  if (!cause) return '—';
  if (cause.startsWith('HTTP')) return 'Systém mesta hlásenie odmietol. Dajte vedieť správcovi aplikácie.';
  return 'So systémom mesta sa nepodarilo spojiť. Obyvateľ môže hlásenie odoslať znova.';
}

const COLUMNS: ReadonlyArray<Column<IntegrationLog>> = [
  { label: 'Čas', cell: (log) => formatOperatorDateTime(log.created_at) },
  { label: 'Výsledok', cell: (log) => STATUS_LABELS[log.status] ?? log.status },
  { label: 'Dôvod', cell: reason },
];

const load = () => adminApi.getIntegrationLogs();

export function ForwardingLog() {
  const { data, loading, error, reload } = useAdminRequest(load, { failure: 'Načítanie zlyhalo' });
  if (loading) return <p role="status">Načítavam záznamy…</p>;
  if (!data) return <RequestError message={error} onRetry={reload} />;
  if (data.length === 0) return <p className={styles.emptyState}>Do AUSEMIO sa zatiaľ nič neodosielalo.</p>;
  return <DataTable columns={COLUMNS} rows={data} rowKey={(log) => log.id} />;
}
