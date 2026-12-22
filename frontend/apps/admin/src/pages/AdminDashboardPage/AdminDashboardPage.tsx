import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminPath } from '@admin/config/adminRoutes';
import { AdminImportPanel } from '@admin/components/AdminImportPanel/AdminImportPanel';
import { AusemioForwardingCard } from '@admin/components/AusemioForwardingCard/AusemioForwardingCard';
import { EmailVerificationCard } from '@admin/components/EmailVerificationCard/EmailVerificationCard';
import { ExportMenu } from '@admin/components/ExportMenu/ExportMenu';
import { ReportsTable } from '@admin/components/ReportsTable/ReportsTable';
import { adminApi } from '@admin/services/adminApi';
import type { AdminDashboardOverview } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';
import pageStyles from './AdminDashboardPage.module.css';

export function AdminDashboardPage() {
  const [overview, setOverview] = useState<AdminDashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    adminApi
      .getDashboardOverview()
      .then(setOverview)
      .catch(() => {
        /* The older numbers stay. */
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getDashboardOverview()
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, 'Prehľad sa nepodarilo načítať'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className={`${styles.page} ${pageStyles.dashboard}`}>
      <header className={styles.header}>
        <h1 className={styles.heading}>Prehľad verejného osvetlenia</h1>
        <Link to={adminPath('street-lights/new')} className={styles.button}>
          Nový svetelný bod
        </Link>
      </header>

      {loading && <p role="status">Načítavam prehľad…</p>}
      {error && (
        <div className={styles.error} role="alert">
          <p>{error}</p>
          <button type="button" className={styles.buttonSecondary} onClick={() => window.location.reload()}>
            Skúsiť znova
          </button>
        </div>
      )}
      {!loading && overview && (
        <>
          <div className={pageStyles.metrics} aria-label="Súhrnné údaje">
            {(
              [
                ['Svetelné body', overview.inventoryTotal, 'street-lights'],
                ['Hlásenia za 24 hodín', overview.reports24h, 'reports?period=24h'],
                ['Hlásenia za 7 dní', overview.reports7d, 'reports?period=7d'],
                ['Hlásenia za 30 dní', overview.reports30d, 'reports?period=30d'],
              ] as const
            ).map(([label, value, target]) => (
              <Link key={label} to={adminPath(target)} className={pageStyles.metric}>
                <span className={pageStyles.metricLabel}>{label}</span>
                <strong>{value.toLocaleString('sk-SK')}</strong>
              </Link>
            ))}
          </div>

          <div className={pageStyles.tools}>
            <AdminImportPanel actions={<ExportMenu />} onImported={refresh} />
            <div className={pageStyles.settings}>
              <AusemioForwardingCard />
              <EmailVerificationCard />
            </div>
          </div>

          <section className={pageStyles.activity} aria-labelledby="recent-reports-heading">
            <div className={pageStyles.activityHeader}>
              <div>
                <h2 id="recent-reports-heading">Nedávne hlásenia</h2>
                <p className={styles.muted}>Posledných 8 hlásení.</p>
              </div>
              <Link to={adminPath('reports')} className={styles.linkButton}>
                Všetky hlásenia
              </Link>
            </div>
            {overview.recent.length === 0 ? (
              <div className={pageStyles.empty}>
                <h3>Zatiaľ bez hlásení</h3>
                <p className={styles.muted}>Po prvom hlásení sa tu zobrazí jeho čas, svetelný bod a typ poruchy.</p>
              </div>
            ) : (
              <ReportsTable rows={overview.recent} />
            )}
          </section>
        </>
      )}
    </section>
  );
}
