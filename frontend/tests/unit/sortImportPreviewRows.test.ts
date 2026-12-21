import { describe, expect, it } from 'vitest';
import { sortImportPreviewRows } from '@admin/utils/sortImportPreviewRows';
import type { ImportRowResult } from '@admin/types/admin';

const rows: ImportRowResult[] = [
  { rowIndex: 4, inventoryNumber: 'L-4', action: 'error', message: 'Invalid' },
  { rowIndex: 2, inventoryNumber: 'L-2', action: 'update' },
  { rowIndex: 1, inventoryNumber: 'L-1', action: 'create' },
  { rowIndex: 3, inventoryNumber: 'L-3', action: 'skip' },
];

describe('sortImportPreviewRows', () => {
  it('sorts actions in the existing create/update/skip/error order', () => {
    expect(sortImportPreviewRows(rows, 'action', 'asc').map((row) => row.action)).toEqual([
      'create',
      'update',
      'skip',
      'error',
    ]);
  });

  it('sorts row indexes descending without mutating the input array', () => {
    const sorted = sortImportPreviewRows(rows, 'rowIndex', 'desc');
    expect(sorted.map((row) => row.rowIndex)).toEqual([4, 3, 2, 1]);
    expect(rows.map((row) => row.rowIndex)).toEqual([4, 2, 1, 3]);
    expect(sorted).not.toBe(rows);
  });

  it('sorts inventory numbers in both directions with Slovak collation', () => {
    const mixed: ImportRowResult[] = [
      { rowIndex: 1, inventoryNumber: 'č-2', action: 'create' },
      { rowIndex: 2, inventoryNumber: 'a-1', action: 'create' },
      { rowIndex: 3, inventoryNumber: 'd-3', action: 'create' },
    ];
    expect(sortImportPreviewRows(mixed, 'inventoryNumber', 'asc').map((row) => row.inventoryNumber))
      .toEqual(['a-1', 'č-2', 'd-3']);
    expect(sortImportPreviewRows(mixed, 'inventoryNumber', 'desc').map((row) => row.inventoryNumber))
      .toEqual(['d-3', 'č-2', 'a-1']);
  });

  it('treats a missing message as empty text when sorting by message', () => {
    const withMessages: ImportRowResult[] = [
      { rowIndex: 1, inventoryNumber: 'L-1', action: 'error', message: 'Zeta' },
      { rowIndex: 2, inventoryNumber: 'L-2', action: 'skip' },
      { rowIndex: 3, inventoryNumber: 'L-3', action: 'error', message: 'Alfa' },
    ];
    expect(sortImportPreviewRows(withMessages, 'message', 'asc').map((row) => row.rowIndex))
      .toEqual([2, 3, 1]);
  });

  it('places unknown actions after every known action', () => {
    const unknown = [
      { rowIndex: 1, inventoryNumber: 'L-1', action: 'mystery' },
      { rowIndex: 2, inventoryNumber: 'L-2', action: 'error' },
    ] as unknown as ImportRowResult[];
    expect(sortImportPreviewRows(unknown, 'action', 'asc').map((row) => row.rowIndex)).toEqual([2, 1]);
  });

  it('keeps the input order for an unrecognized sort key', () => {
    expect(sortImportPreviewRows(rows, 'unknownKey', 'asc').map((row) => row.rowIndex)).toEqual([4, 2, 1, 3]);
  });
});
