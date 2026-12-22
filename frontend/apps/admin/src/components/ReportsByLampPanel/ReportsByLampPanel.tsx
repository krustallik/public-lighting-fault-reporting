import { useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import { RequestError } from '@admin/components/RequestError/RequestError';
import { adminPath } from '@admin/config/adminRoutes';
import { useAdminRequest } from '@admin/hooks/useAdminRequest';
import { adminApi } from '@admin/services/adminApi';
import shared from '@admin/styles/adminShared.module.css';
import { mapAdminStreetLight, type AdminStreetLight, type StreetLightReportPeriod } from '@admin/types/admin';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';
import styles from './ReportsByLampPanel.module.css';

const PERIODS: ReadonlyArray<{ value: StreetLightReportPeriod; label: string }> = [
  { value: '24h', label: 'Posledných 24 hodín' },
  { value: '7d', label: 'Posledných 7 dní' },
  { value: '30d', label: 'Posledných 30 dní' },
  { value: '90d', label: 'Posledných 90 dní' },
  { value: 'all', label: 'Za celé obdobie' },
];

const PAGE_SIZE = 10;

const COLUMNS: ReadonlyArray<Column<AdminStreetLight>> = [
  {
    label: 'Svetelný bod',
    cell: (lamp) => <Link to={adminPath('street-lights', lamp.id)}>{lamp.inventoryNumber}</Link>,
  },
  { label: 'Hlásenia', cell: (lamp) => lamp.reportCount },
  { label: 'Posledné hlásenie', cell: (lamp) => (lamp.lastReport ? formatOperatorDateTime(lamp.lastReport) : '—') },
];

/** Every lamp reported in the chosen period, the most reported first. Page and period live in the address. */
export function ReportsByLampPanel() {
  const [params, setParams] = useSearchParams();
  const page = readPageParam(params, 'lampPage');
  const period = PERIODS.find(({ value }) => value === params.get('period'))?.value ?? '30d';
  const { data, loading, error, reload } = useAdminRequest(
    useCallback(
      (signal: AbortSignal) =>
        adminApi.listStreetLights({
          page,
          limit: PAGE_SIZE,
          sortBy: 'report_count',
          sortOrder: 'desc',
          period,
          reportedOnly: true,
          signal,
        }),
      [page, period],
    ),
    {
      failure: 'Svetelné body s hláseniami sa nepodarilo načítať.',
      onLoaded: ({ pagination }) => normalizePageParam(params, setParams, pagination.totalPages, 'lampPage'),
    },
  );
  const lamps = data?.items.map(mapAdminStreetLight) ?? [];

  return (
    <section className={shared.card} aria-labelledby="by-lamp-heading">
      <div className={shared.cardHeader}>
        <div>
          <h2 id="by-lamp-heading">Svetelné body s hláseniami</h2>
          <p className={shared.muted}>Zoradené podľa počtu hlásení za zvolené obdobie.</p>
        </div>
        <label className={shared.selectField}>
          <span>Obdobie</span>
          <select
            value={period}
            onChange={(event) => updateAdminQuery(setParams, { period: event.target.value, lampPage: null })}
          >
            {PERIODS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <RequestError message={error} onRetry={reload} />
      {loading && lamps.length === 0 && <p role="status">Načítavam svetelné body…</p>}
      {!error && !loading && lamps.length === 0 && (
        <p className={shared.muted}>V zvolenom období neboli nahlásené žiadne svetelné body.</p>
      )}
      {data && lamps.length > 0 && (
        <div className={styles.table}>
          <DataTable columns={COLUMNS} rows={lamps} rowKey={(lamp) => lamp.id} busy={loading} />
          <AdminPagination
            label="Stránkovanie svetelných bodov"
            page={page}
            totalPages={data.pagination.totalPages}
            totalRecords={data.pagination.total}
            disabled={loading}
            onPageChange={(next) => updateAdminQuery(setParams, { lampPage: next === 1 ? null : next })}
          />
        </div>
      )}
    </section>
  );
}
