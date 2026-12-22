import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { ReportsByLampPanel } from '@admin/components/ReportsByLampPanel/ReportsByLampPanel';
import { ReportsTable } from '@admin/components/ReportsTable/ReportsTable';
import { RequestError } from '@admin/components/RequestError/RequestError';
import { useAdminRequest } from '@admin/hooks/useAdminRequest';
import { adminApi } from '@admin/services/adminApi';
import styles from '@admin/styles/adminShared.module.css';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';

const PAGE_SIZE = 25;
const pageCount = (total: number) => Math.ceil(total / PAGE_SIZE) || 1;

export function AdminFaultReportsPage() {
  const [params, setParams] = useSearchParams();
  const page = readPageParam(params);
  const { data, loading, error, reload } = useAdminRequest(
    useCallback(() => adminApi.getFaultReportHistory({ limit: PAGE_SIZE, page }), [page]),
    {
      failure: 'Hlásenia sa nepodarilo načítať.',
      onLoaded: ({ total }) => normalizePageParam(params, setParams, pageCount(total)),
    },
  );

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.heading}>Hlásenia porúch</h1>
          <p className={styles.muted}>Kontaktné údaje a opis od obyvateľa sa neukladajú.</p>
        </div>
      </header>
      <ReportsByLampPanel />
      <h2 className={styles.sectionTitle}>Všetky hlásenia</h2>
      <RequestError message={error} onRetry={reload} />
      {loading && <p role="status">Načítavam hlásenia…</p>}
      {!loading && data?.items.length === 0 && <p className={styles.emptyState}>Nie sú evidované žiadne hlásenia.</p>}
      {!loading && data && data.items.length > 0 && <ReportsTable rows={data.items} />}
      {data && (
        <AdminPagination
          page={page}
          totalPages={pageCount(data.total)}
          totalRecords={data.total}
          disabled={loading}
          onPageChange={(next) => updateAdminQuery(setParams, { page: next === 1 ? null : next })}
        />
      )}
    </section>
  );
}
