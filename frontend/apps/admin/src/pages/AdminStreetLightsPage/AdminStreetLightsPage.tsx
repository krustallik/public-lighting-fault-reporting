import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { ExportMenu } from '@admin/components/ExportMenu/ExportMenu';
import { SortableColumnHeader } from '@admin/components/SortableColumnHeader/SortableColumnHeader';
import { adminPath } from '@admin/config/adminRoutes';
import { adminApi } from '@admin/services/adminApi';
import { mapAdminStreetLight } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';

type StreetLightSortBy = 'id' | 'inventory_number';
type SortOrder = 'asc' | 'desc';

const SORT_LABELS: Record<StreetLightSortBy, string> = {
  id: 'ID',
  inventory_number: 'Číslo stožiara',
};
const validSortColumns = new Set<string>(Object.keys(SORT_LABELS));

const MOBILE_SORTS: ReadonlyArray<{ sortBy: StreetLightSortBy; sortOrder: SortOrder; label: string }> = [
  { sortBy: 'id', sortOrder: 'asc', label: 'ID – vzostupne' },
  { sortBy: 'id', sortOrder: 'desc', label: 'ID – zostupne' },
  { sortBy: 'inventory_number', sortOrder: 'asc', label: 'Číslo stožiara – vzostupne' },
  { sortBy: 'inventory_number', sortOrder: 'desc', label: 'Číslo stožiara – zostupne' },
];

export function AdminStreetLightsPage() {
  const [params, setParams] = useSearchParams();
  const querySearch = params.get('search') ?? '';
  const page = readPageParam(params);
  const rawSort = params.get('sortBy');
  const sortBy: StreetLightSortBy = rawSort && validSortColumns.has(rawSort) ? rawSort as StreetLightSortBy : 'id';
  const sortOrder: SortOrder = params.get('sortOrder') === 'desc' ? 'desc' : 'asc';
  const [search, setSearch] = useState(querySearch);
  // The previous rows stay on screen while the next page loads, so the table, toolbar and
  // pagination are never torn down and the scroll position does not jump.
  const [rows, setRows] = useState<ReturnType<typeof mapAdminStreetLight>[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => setSearch(querySearch), [querySearch]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = search.trim().slice(0, 100);
      if (next !== querySearch) updateAdminQuery(setParams, { search: next || null, page: null }, true);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, querySearch, setParams]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    adminApi.listStreetLights({ page, limit: 25, search: querySearch, sortBy, sortOrder, signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setRows(data.items.map(mapAdminStreetLight));
      setTotalPages(data.pagination.totalPages);
      setTotal(data.pagination.total);
      normalizePageParam(params, setParams, data.pagination.totalPages);
    }).catch((err) => {
      if (controller.signal.aborted) return;
      setRows([]);
      setError(err instanceof Error ? err.message : 'Načítanie zlyhalo');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, querySearch, sortBy, sortOrder, reloadVersion]);

  const handleSort = (column: string, order: SortOrder) => updateAdminQuery(setParams, { sortBy: column, sortOrder: order, page: null });
  const resetFilters = () => {
    setSearch('');
    updateAdminQuery(setParams, { search: null, page: null }, true);
  };

  return (
    <section className={`${styles.page} ${styles.widePage}`}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.heading}>Svetelné body{!error && (rows.length > 0 || !loading) && ` (${total.toLocaleString('sk-SK')})`}</h1>
          <p className={styles.muted}>Svetelný bod tvorí číslo stožiara a súradnice. Hlásenia porúch sú na stránke Hlásenia porúch.</p>
        </div>
        <Link to={adminPath('street-lights/new')} className={styles.button}>Nový svetelný bod</Link>
      </header>

      <div className={styles.toolbar} aria-label="Vyhľadávanie a filtre svetelných bodov">
        <label className={styles.filterSearch}>
          <span className={styles.srOnly}>Hľadať podľa ID alebo čísla stožiara</span>
          <input type="search" aria-label="Hľadať svetelný bod" placeholder="ID alebo číslo stožiara…" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label className={`${styles.toolbarField} ${styles.mobileOnly}`}>
          <span>Zoradiť</span>
          <select
            value={`${sortBy}:${sortOrder}`}
            onChange={(event) => { const [column, order] = event.target.value.split(':'); handleSort(column, order as SortOrder); }}
          >
            {MOBILE_SORTS.map((entry) => (
              <option key={`${entry.sortBy}:${entry.sortOrder}`} value={`${entry.sortBy}:${entry.sortOrder}`}>{entry.label}</option>
            ))}
          </select>
        </label>
        <div className={styles.toolbarActions}>
          <ExportMenu search={search} />
          <button type="button" className={styles.buttonSecondary} onClick={resetFilters} disabled={!search}>Vymazať filtre</button>
        </div>
      </div>

      <p className={styles.statusLine} role="status">{loading ? 'Načítavam svetelné body…' : ''}</p>
      {error && <>
        <p className={styles.error} role="alert">{error}</p>
        <button type="button" className={styles.buttonSecondary} onClick={() => setReloadVersion((version) => version + 1)}>Skúsiť znova</button>
      </>}
      {!error && <>
        <div className={`${styles.tableWrap} ${loading ? styles.busy : ''}`} aria-busy={loading}>
          <table className={`${styles.table} ${styles.stackTable}`}>
            <thead><tr>
              {(['id', 'inventory_number'] as const).map((column) => (
                <th key={column} aria-sort={sortBy === column ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <SortableColumnHeader label={SORT_LABELS[column]} column={column} sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
              ))}
              <th scope="col">Šírka</th><th scope="col">Dĺžka</th>
              <th scope="col">Akcie</th>
            </tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <td data-label="ID">{row.id}</td>
                <td data-label="Číslo stožiara">{row.inventoryNumber}</td>
                <td data-label="Šírka">{row.latitude}</td>
                <td data-label="Dĺžka">{row.longitude}</td>
                <td data-label="Akcie" className={styles.rowActions}>
                  <Link to={adminPath('street-lights', row.id)}>Detail</Link>{' · '}<Link to={adminPath('street-lights', row.id, 'edit')}>Upraviť</Link>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {!loading && rows.length === 0 && <p className={styles.emptyState}>Pre zadaný výber sa nenašli žiadne svetelné body. Skúste upraviť alebo vymazať filtre.</p>}
        <AdminPagination page={page} totalPages={totalPages} totalRecords={total} onPageChange={(nextPage) => updateAdminQuery(setParams, { page: nextPage === 1 ? null : nextPage })} />
      </>}
    </section>
  );
}
