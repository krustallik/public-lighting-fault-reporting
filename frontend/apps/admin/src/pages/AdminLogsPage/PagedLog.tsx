import { useCallback, type Key } from 'react';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import { RequestError } from '@admin/components/RequestError/RequestError';
import { useAdminRequest } from '@admin/hooks/useAdminRequest';
import styles from '@admin/styles/adminShared.module.css';

const PAGE_SIZE = 25;
const pageCount = (total: number) => Math.ceil(total / PAGE_SIZE) || 1;

/** Which page a log shows. It lives in the address, so the page component keeps it. */
export interface LogPaging {
  page: number;
  onPageChange: (page: number) => void;
  /** Tells how many pages there are, so a page number that does not exist can be corrected. */
  onPageCount: (pages: number) => void;
}

interface PagedLogProps<Row> {
  /** Must not change between renders: every new function loads the page again. */
  load: (range: { page: number; limit: number }) => Promise<{ items: Row[]; total: number }>;
  columns: ReadonlyArray<Column<Row>>;
  empty: string;
  paging: LogPaging;
}

export function PagedLog<Row extends { id: Key }>({ load, columns, empty, paging }: PagedLogProps<Row>) {
  const { page, onPageChange, onPageCount } = paging;
  const { data, loading, error, reload } = useAdminRequest(
    useCallback(() => load({ page, limit: PAGE_SIZE }), [load, page]),
    { failure: 'Načítanie zlyhalo', onLoaded: ({ total }) => onPageCount(pageCount(total)) },
  );

  if (loading) return <p role="status">Načítavam záznamy…</p>;
  if (!data) return <RequestError message={error} onRetry={reload} />;
  return (
    <>
      {data.items.length === 0 ? (
        <p className={styles.emptyState}>{empty}</p>
      ) : (
        <DataTable columns={columns} rows={data.items} rowKey={(row) => row.id} />
      )}
      <AdminPagination
        page={page}
        totalPages={pageCount(data.total)}
        totalRecords={data.total}
        onPageChange={onPageChange}
      />
    </>
  );
}
