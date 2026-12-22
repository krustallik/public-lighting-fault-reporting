import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adminApi } from '@admin/services/adminApi';
import type { FaultReportHistoryRow } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { ReportsTable } from '@admin/components/ReportsTable/ReportsTable';
import { ReportsByLampPanel } from '@admin/components/ReportsByLampPanel/ReportsByLampPanel';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';

const PAGE_SIZE = 25;

export function AdminFaultReportsPage() {
  const [items, setItems] = useState<FaultReportHistoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [params, setParams] = useSearchParams();
  const page = readPageParam(params);
  const [totalPages, setTotalPages] = useState(1);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let current = true;
    setBusy(true);
    setError(null);
    void adminApi.getFaultReportHistory({ limit: PAGE_SIZE, page }).then((result) => {
      if (!current) return;
      setItems(result.items);
      setTotal(result.total);
      const pages = Math.ceil(result.total / PAGE_SIZE) || 1;
      setTotalPages(pages);
      normalizePageParam(params, setParams, pages);
    }).catch((cause: unknown) => {
      if (!current) return;
      setError(cause instanceof Error ? cause.message : 'Hlásenia sa nepodarilo načítať.');
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
    // Not `params`: the lamp table above keeps its own page there and must not reload this one.
  }, [page, reloadVersion]);

  return (
    <section className={styles.page}>
      <header className={styles.header}><div>
        <h1 className={styles.heading}>Hlásenia porúch</h1>
        <p className={styles.muted}>Kontaktné údaje a opis od obyvateľa sa neukladajú.</p>
      </div></header>
      <ReportsByLampPanel />
      <h2 className={styles.sectionTitle}>Všetky hlásenia</h2>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {busy && <p role="status">Načítavam hlásenia…</p>}
      {!busy && !error && items.length === 0 && <p className={styles.emptyState}>Nie sú evidované žiadne hlásenia.</p>}
      {!busy && !error && items.length > 0 && <ReportsTable rows={items} />}
      <AdminPagination
        page={page}
        totalPages={totalPages}
        totalRecords={total}
        disabled={busy}
        onPageChange={(nextPage) => updateAdminQuery(setParams, { page: nextPage === 1 ? null : nextPage })}
      />
      {error && <button type="button" className={styles.buttonSecondary} onClick={() => setReloadVersion((value) => value + 1)}>Skúsiť znova</button>}
    </section>
  );
}
