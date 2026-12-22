import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { adminPath } from '@admin/config/adminRoutes';
import { adminApi } from '@admin/services/adminApi';
import { mapAdminStreetLight, type StreetLightReportPeriod } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';

const PERIODS: ReadonlyArray<{ value: StreetLightReportPeriod; label: string }> = [
  { value: '24h', label: 'Posledných 24 hodín' },
  { value: '7d', label: 'Posledných 7 dní' },
  { value: '30d', label: 'Posledných 30 dní' },
  { value: '90d', label: 'Posledných 90 dní' },
  { value: 'all', label: 'Za celé obdobie' },
];

const PAGE_SIZE = 10;

/** Every lamp reported in the chosen period, the most reported first. Page and period live in the address. */
export function ReportsByLampPanel() {
  const [params, setParams] = useSearchParams();
  const page = readPageParam(params, 'lampPage');
  const period = PERIODS.find(({ value }) => value === params.get('period'))?.value ?? '30d';
  const [rows, setRows] = useState<ReturnType<typeof mapAdminStreetLight>[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    adminApi.listStreetLights({ page, limit: PAGE_SIZE, sortBy: 'report_count', sortOrder: 'desc', period, reportedOnly: true, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setRows(data.items.map(mapAdminStreetLight));
        setTotal(data.pagination.total);
        setTotalPages(data.pagination.totalPages);
        normalizePageParam(params, setParams, data.pagination.totalPages, 'lampPage');
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setRows([]);
        setError(cause instanceof Error ? cause.message : 'Svetelné body s hláseniami sa nepodarilo načítať.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, period, reloadVersion]);

  return (
    <section className={styles.card} aria-labelledby="by-lamp-heading">
      <div className={styles.importHeader}>
        <div>
          <h2 id="by-lamp-heading">Svetelné body s hláseniami</h2>
          <p className={styles.muted}>
            Zoradené podľa počtu hlásení za zvolené obdobie.
          </p>
        </div>
        <label className={styles.toolbarField}>
          <span>Obdobie</span>
          <select value={period} onChange={(event) => updateAdminQuery(setParams, { period: event.target.value, lampPage: null })}>
            {PERIODS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
          </select>
        </label>
      </div>

      {error && <>
        <p className={styles.error} role="alert">{error}</p>
        <button type="button" className={styles.buttonSecondary} onClick={() => setReloadVersion((version) => version + 1)}>Skúsiť znova</button>
      </>}
      {!error && loading && rows.length === 0 && <p role="status">Načítavam svetelné body…</p>}
      {!error && !loading && rows.length === 0 && <p className={styles.muted}>V zvolenom období neboli nahlásené žiadne svetelné body.</p>}
      {!error && rows.length > 0 && <>
        <div className={`${styles.tableWrap} ${loading ? styles.busy : ''}`} aria-busy={loading}>
          <table className={`${styles.table} ${styles.stackTable}`}>
            <thead><tr><th>Svetelný bod</th><th>Hlásenia</th><th>Posledné hlásenie</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <td data-label="Svetelný bod"><Link to={adminPath('street-lights', row.id)}>{row.inventoryNumber}</Link></td>
                <td data-label="Hlásenia">{row.reportCount}</td>
                <td data-label="Posledné hlásenie">{row.lastReport ? formatOperatorDateTime(row.lastReport) : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <AdminPagination label="Stránkovanie svetelných bodov" page={page} totalPages={totalPages} totalRecords={total} disabled={loading} onPageChange={(next) => updateAdminQuery(setParams, { lampPage: next === 1 ? null : next })} />
      </>}
    </section>
  );
}
