import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminPath } from '@admin/config/adminRoutes';
import { adminApi } from '@admin/services/adminApi';
import { mapAdminStreetLight, type StreetLightReportPeriod } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';

const PERIODS: ReadonlyArray<{ value: StreetLightReportPeriod; label: string }> = [
  { value: '24h', label: 'Posledných 24 hodín' },
  { value: '7d', label: 'Posledných 7 dní' },
  { value: '30d', label: 'Posledných 30 dní' },
  { value: '90d', label: 'Posledných 90 dní' },
  { value: 'all', label: 'Za celé obdobie' },
];

const LIMIT = 10;

/** The lamps with the most reports in the chosen period, with the time of their last report. */
export function ReportsByLampPanel() {
  const [period, setPeriod] = useState<StreetLightReportPeriod>('30d');
  const [rows, setRows] = useState<ReturnType<typeof mapAdminStreetLight>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    adminApi.listStreetLights({ limit: LIMIT, sortBy: 'report_count', sortOrder: 'desc', period, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setRows(data.items.map(mapAdminStreetLight).filter((row) => row.reportCount > 0));
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setRows([]);
        setError(cause instanceof Error ? cause.message : 'Svetelné body s hláseniami sa nepodarilo načítať.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [period]);

  return (
    <section className={styles.card} aria-labelledby="by-lamp-heading">
      <div className={styles.importHeader}>
        <div>
          <h2 id="by-lamp-heading">Svetelné body s hláseniami</h2>
          <p className={styles.muted}>
            Najviac {LIMIT} svetelných bodov s najväčším počtom hlásení za zvolené obdobie. Všetky body nájdete v sekcii Svetelné body.
          </p>
        </div>
        <label className={styles.toolbarField}>
          <span>Obdobie</span>
          <select value={period} onChange={(event) => setPeriod(event.target.value as StreetLightReportPeriod)}>
            {PERIODS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
          </select>
        </label>
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {!error && loading && <p role="status">Načítavam svetelné body…</p>}
      {!error && !loading && rows.length === 0 && <p className={styles.muted}>V zvolenom období neboli nahlásené žiadne svetelné body.</p>}
      {!error && !loading && rows.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.stackTable}`}>
            <thead><tr><th>Svetelný bod</th><th>Hlásenia</th><th>Posledné hlásenie</th><th>Detail</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <td data-label="Svetelný bod">{row.inventoryNumber}</td>
                <td data-label="Hlásenia">{row.reportCount}</td>
                <td data-label="Posledné hlásenie">{row.lastReport ? formatOperatorDateTime(row.lastReport) : '—'}</td>
                <td data-label="Detail"><Link to={adminPath('street-lights', row.id)}>Otvoriť</Link></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
