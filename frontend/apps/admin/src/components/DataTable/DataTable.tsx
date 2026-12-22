import type { Key, ReactNode } from 'react';
import { SortableColumnHeader, type SortOrder } from '@admin/components/SortableColumnHeader/SortableColumnHeader';
import styles from './DataTable.module.css';

export interface Column<Row> {
  label: string;
  cell: (row: Row) => ReactNode;
  /** The name by which the server sorts; without it the column cannot be sorted. */
  sortKey?: string;
  /** Times and numbers stay on one line. */
  noWrap?: 'header' | 'cells';
  /** Links and buttons for the row. */
  actions?: boolean;
}

interface DataTableProps<Row> {
  columns: ReadonlyArray<Column<Row>>;
  rows: readonly Row[];
  rowKey: (row: Row) => Key;
  sort?: { by: string; order: SortOrder; disabled?: boolean; onSort: (column: string, order: SortOrder) => void };
  /** New rows are on their way; the old ones stay visible until they arrive. */
  busy?: boolean;
}

/** The table of the administration. On a phone each row becomes a card with the column names beside the values. */
export function DataTable<Row>({ columns, rows, rowKey, sort, busy = false }: DataTableProps<Row>) {
  return (
    <div className={`${styles.wrap} ${busy ? styles.busy : ''}`} aria-busy={busy}>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((column, index) => (
              <HeaderCell key={index} column={column} sort={sort} />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map(({ label, cell, noWrap, actions }, index) => (
                <td
                  key={index}
                  data-label={label}
                  className={actions ? styles.actions : noWrap === 'cells' ? styles.noWrap : undefined}
                >
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HeaderCell<Row>({ column, sort }: { column: Column<Row>; sort: DataTableProps<Row>['sort'] }) {
  const { label, sortKey, noWrap } = column;
  if (!sort || !sortKey) {
    return (
      <th scope="col" className={noWrap === 'header' ? styles.noWrap : undefined}>
        {label}
      </th>
    );
  }
  const direction = sort.order === 'asc' ? 'ascending' : 'descending';
  return (
    <th scope="col" aria-sort={sort.by === sortKey ? direction : 'none'}>
      <SortableColumnHeader
        label={label}
        column={sortKey}
        sortBy={sort.by}
        sortOrder={sort.order}
        disabled={sort.disabled}
        onSort={sort.onSort}
      />
    </th>
  );
}
