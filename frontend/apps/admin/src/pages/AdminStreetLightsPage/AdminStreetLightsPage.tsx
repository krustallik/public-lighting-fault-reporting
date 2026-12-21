import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SortableColumnHeader } from '@admin/components/SortableColumnHeader/SortableColumnHeader';
import { adminPath } from '@admin/config/adminRoutes';
import { adminApi } from '@admin/services/adminApi';
import { mapAdminStreetLight } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';

type StreetLightSortBy = 'id' | 'inventory_number';
const validSortColumns = new Set<StreetLightSortBy>(['id', 'inventory_number']);

export function AdminStreetLightsPage() {
  const [params, setParams] = useSearchParams();
  const querySearch = params.get('search') ?? '';
  const page = readPageParam(params);
  const rawSort = params.get('sortBy') as StreetLightSortBy | null;
  const sortBy: StreetLightSortBy = rawSort && validSortColumns.has(rawSort) ? rawSort : 'id';
  const sortOrder = params.get('sortOrder') === 'desc' ? 'desc' : 'asc';
  const [search, setSearch] = useState(querySearch);
  const [rows, setRows] = useState<ReturnType<typeof mapAdminStreetLight>[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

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
    setLoading(true); setError(null);
    adminApi.listStreetLights({ page, limit: 25, search: querySearch, sortBy, sortOrder, signal: controller.signal }).then((data) => {
      setRows(data.items.map(mapAdminStreetLight)); setTotalPages(data.pagination.totalPages); setTotal(data.pagination.total);
      normalizePageParam(params, setParams, data.pagination.totalPages);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Načítanie zlyhalo');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, querySearch, sortBy, sortOrder]);

  const handleSort = (column: string, order: 'asc' | 'desc') => updateAdminQuery(setParams, { sortBy: column, sortOrder: order, page: null });

  const handleExport = async (format: 'csv' | 'json' | 'geojson') => {
    setExportError(null);
    try {
      await adminApi.exportStreetLights(format, { search: search.trim() });
    } catch (err) { setExportError(err instanceof Error ? err.message : 'Export zlyhal'); }
  };

  const resetFilters = () => { setSearch(''); updateAdminQuery(setParams, { search: null, page: null }, true); };

  return (
    <section className={`${styles.page} ${styles.widePage}`}>
      <header className={styles.header}><div>
        <h1 className={styles.heading}>Svetelné body ({total.toLocaleString('sk-SK')})</h1>
        <p className={styles.muted}>Svetelný bod tvorí číslo stožiara a súradnice. Vyhľadávanie prehľadáva číslo stožiara aj ID.</p>
      </div></header>

      <div className={styles.filters} aria-label="Vyhľadávanie a filtre svetelných bodov">
        <label className={styles.filterSearch}>
          <span className={styles.srOnly}>Hľadať podľa ID alebo čísla stožiara</span>
          <input type="search" aria-label="Hľadať svetelný bod" placeholder="ID alebo číslo stožiara…" value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <div className={styles.filterActions}>
          <button type="button" className={styles.buttonSecondary} onClick={resetFilters} disabled={!search}>Vymazať filtre</button>
          <button type="button" className={styles.buttonSecondary} onClick={() => void handleExport('csv')}>Export CSV</button>
          <button type="button" className={styles.buttonSecondary} onClick={() => void handleExport('json')}>Export JSON</button>
          <button type="button" className={styles.buttonSecondary} onClick={() => void handleExport('geojson')}>Export GeoJSON</button>
        </div>
      </div>
      {exportError && <p className={styles.error} role="alert">{exportError}</p>}
      {loading && <p role="status">Načítavam svetelné body…</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!loading && !error && <>
        <div className={styles.tableWrap}><table className={styles.table}>
          <thead><tr>
            {(['id', 'inventory_number'] as const).map((column) => {
              const labels = { id: 'ID', inventory_number: 'Číslo stožiara' };
              return <th key={column} aria-sort={sortBy === column ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}><SortableColumnHeader label={labels[column]} column={column} sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} /></th>;
            })}
            <th scope="col">Šírka</th><th scope="col">Dĺžka</th><th scope="col">Akcie</th>
          </tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td>{row.id}</td><td>{row.inventoryNumber}</td><td>{row.latitude}</td><td>{row.longitude}</td>
            <td><Link to={adminPath('street-lights', row.id)}>Detail</Link>{' · '}<Link to={adminPath('street-lights', row.id, 'edit')}>Upraviť</Link></td>
          </tr>)}</tbody>
        </table></div>
        {rows.length === 0 && <p className={styles.emptyState}>Pre zadaný výber sa nenašli žiadne svetelné body. Skúste upraviť alebo vymazať filtre.</p>}
        <AdminPagination page={page} totalPages={totalPages} totalRecords={total} disabled={loading} onPageChange={(nextPage) => updateAdminQuery(setParams, { page: nextPage === 1 ? null : nextPage })} />
      </>}
    </section>
  );
}
