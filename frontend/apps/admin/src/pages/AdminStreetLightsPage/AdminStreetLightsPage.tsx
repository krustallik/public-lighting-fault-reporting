import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import { ExportMenu } from '@admin/components/ExportMenu/ExportMenu';
import { RequestError } from '@admin/components/RequestError/RequestError';
import type { SortOrder } from '@admin/components/SortableColumnHeader/SortableColumnHeader';
import { adminPath } from '@admin/config/adminRoutes';
import { useAdminRequest } from '@admin/hooks/useAdminRequest';
import { adminApi } from '@admin/services/adminApi';
import shared from '@admin/styles/adminShared.module.css';
import { mapAdminStreetLight, type AdminStreetLight } from '@admin/types/admin';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';
import styles from './AdminStreetLightsPage.module.css';

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

const COLUMNS: ReadonlyArray<Column<AdminStreetLight>> = [
  { label: 'ID', sortKey: 'id', cell: (lamp) => lamp.id },
  { label: 'Číslo stožiara', sortKey: 'inventory_number', cell: (lamp) => lamp.inventoryNumber },
  { label: 'Šírka', cell: (lamp) => lamp.latitude },
  { label: 'Dĺžka', cell: (lamp) => lamp.longitude },
  {
    label: 'Akcie',
    actions: true,
    cell: (lamp) => (
      <>
        <Link to={adminPath('street-lights', lamp.id)}>Detail</Link>
        {' · '}
        <Link to={adminPath('street-lights', lamp.id, 'edit')}>Upraviť</Link>
      </>
    ),
  },
];

/** On a phone the table has no header, so the sorting is a choice of its own. */
const MOBILE_SORTS = [
  { value: 'id:asc', label: 'ID – vzostupne' },
  { value: 'id:desc', label: 'ID – zostupne' },
  { value: 'inventory_number:asc', label: 'Číslo stožiara – vzostupne' },
  { value: 'inventory_number:desc', label: 'Číslo stožiara – zostupne' },
];

/** The text in the search field; it reaches the address, and so the server, once the typing stops. */
function useSearchField() {
  const [params, setParams] = useSearchParams();
  const applied = params.get('search') ?? '';
  const [text, setText] = useState(applied);

  useEffect(() => setText(applied), [applied]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = text.trim().slice(0, 100);
      if (next !== applied) updateAdminQuery(setParams, { search: next || null, page: null }, true);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text, applied, setParams]);

  const clear = () => {
    setText('');
    updateAdminQuery(setParams, { search: null, page: null }, true);
  };
  return { applied, text, setText, clear };
}

export function AdminStreetLightsPage() {
  const [params, setParams] = useSearchParams();
  const page = readPageParam(params);
  const sortBy = params.get('sortBy') === 'inventory_number' ? 'inventory_number' : 'id';
  const sortOrder: SortOrder = params.get('sortOrder') === 'desc' ? 'desc' : 'asc';
  const search = useSearchField();

  const { data, loading, error, reload } = useAdminRequest(
    useCallback(
      (signal: AbortSignal) =>
        adminApi.listStreetLights({
          page,
          limit: PAGE_SIZE,
          search: search.applied,
          sortBy,
          sortOrder,
          signal,
        }),
      [page, search.applied, sortBy, sortOrder],
    ),
    {
      failure: 'Načítanie zlyhalo',
      onLoaded: ({ pagination }) => normalizePageParam(params, setParams, pagination.totalPages),
    },
  );
  const total = data?.pagination.total ?? 0;
  const lamps = data?.items.map(mapAdminStreetLight) ?? [];
  const sort = (column: string, order: SortOrder) =>
    updateAdminQuery(setParams, { sortBy: column, sortOrder: order, page: null });

  return (
    <section className={`${shared.page} ${shared.widePage}`}>
      <header className={shared.header}>
        <div>
          <h1 className={shared.heading}>Svetelné body{data && ` (${total.toLocaleString('sk-SK')})`}</h1>
          <p className={shared.muted}>
            Svetelný bod tvorí číslo stožiara a súradnice. Hlásenia porúch sú na stránke Hlásenia porúch.
          </p>
        </div>
        <Link to={adminPath('street-lights/new')} className={shared.button}>
          Nový svetelný bod
        </Link>
      </header>

      <div className={styles.toolbar} aria-label="Vyhľadávanie a filtre svetelných bodov">
        <input
          className={styles.search}
          type="search"
          aria-label="Hľadať svetelný bod"
          placeholder="ID alebo číslo stožiara…"
          value={search.text}
          maxLength={100}
          onChange={(event) => search.setText(event.target.value)}
        />
        <label className={`${shared.selectField} ${styles.mobileSort}`}>
          <span>Zoradiť</span>
          <select
            value={`${sortBy}:${sortOrder}`}
            onChange={(event) => {
              const [column, order] = event.target.value.split(':');
              sort(column, order as SortOrder);
            }}
          >
            {MOBILE_SORTS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.toolbarActions}>
          <ExportMenu search={search.text} />
          <button type="button" className={shared.buttonSecondary} onClick={search.clear} disabled={!search.text}>
            Vymazať filtre
          </button>
        </div>
      </div>

      <p className={styles.statusLine} role="status">
        {loading ? 'Načítavam svetelné body…' : ''}
      </p>
      <RequestError message={error} onRetry={reload} />
      {!error && (
        <>
          <DataTable
            columns={COLUMNS}
            rows={lamps}
            rowKey={(lamp) => lamp.id}
            sort={{ by: sortBy, order: sortOrder, onSort: sort }}
            busy={loading}
          />
          {!loading && lamps.length === 0 && (
            <p className={shared.emptyState}>
              Pre zadaný výber sa nenašli žiadne svetelné body. Skúste upraviť alebo vymazať filtre.
            </p>
          )}
          <AdminPagination
            page={page}
            totalPages={data?.pagination.totalPages ?? 1}
            totalRecords={total}
            onPageChange={(next) => updateAdminQuery(setParams, { page: next === 1 ? null : next })}
          />
        </>
      )}
    </section>
  );
}
