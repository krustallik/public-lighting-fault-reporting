import { describe, expect, it } from 'vitest';
import { markDuplicates, planRow } from '../../src/services/streetLightsImport/planPreview.js';
import type { ParsedImportRow } from '../../src/services/streetLightsImport/types.js';

function row(
  rowIndex: number,
  inventoryNumber: string,
  latitude: number,
  extra: Partial<ParsedImportRow> = {},
): ParsedImportRow {
  return {
    rowIndex,
    inventoryNumber,
    payload: { inventory_number: inventoryNumber, latitude, longitude: 21.2 },
    ...extra,
  };
}

describe('import preview planning', () => {
  it('counts a number repeated at the same place once', () => {
    const marked = markDuplicates([row(1, 'A', 48.7), row(2, 'A', 48.7), row(3, 'B', 48.7)]);
    expect(marked.map((item) => planRow(item, undefined))).toEqual([
      { action: 'create', existingId: null, code: null, reason: null },
      { action: 'skip', existingId: null, code: 'duplicate_in_same_import', reason: 'Duplicita riadku 1' },
      { action: 'create', existingId: null, code: null, reason: null },
    ]);
  });

  it('refuses every row of a number repeated at different places and leaves the read rows as they were', () => {
    const rows = [1, 2, 3, 4, 5, 6].map((index) => row(index, 'A', 48.7 + index / 100));
    const plans = markDuplicates(rows).map((item) => planRow(item, { id: 9, latitude: 48.7, longitude: 21.2 }));
    expect(new Set(plans.map((plan) => plan.action))).toEqual(new Set(['error']));
    expect(plans[0]).toMatchObject({ existingId: null, code: 'conflicting_duplicate_inventory_number' });
    expect(plans[0].reason).toContain('(riadky 1, 2, 3, 4, 5, …)');
    expect(rows[0].payload).not.toBeNull();
  });

  it('does not let a broken twin block the good row', () => {
    const broken: ParsedImportRow = {
      rowIndex: 1,
      inventoryNumber: 'A',
      payload: null,
      errorCode: 'invalid_coordinates',
      message: 'x',
    };
    const [first, second] = markDuplicates([broken, row(2, 'A', 48.7)]);
    expect(planRow(first, undefined)).toMatchObject({ action: 'error', code: 'invalid_coordinates' });
    expect(planRow(second, undefined)).toMatchObject({ action: 'create' });
  });

  it.each([
    [48.7, 'unchanged', 'Svetelný bod už existuje s rovnakými súradnicami'],
    [48.700001, 'update', 'Poloha sa líši o menej ako 1 m; prepíše sa iba pri zapnutej aktualizácii'],
    [48.7005, 'update', 'Poloha sa líši o 56 m; prepíše sa iba pri zapnutej aktualizácii'],
    [48.75, 'update', 'Poloha sa líši o 5,6 km; prepíše sa iba pri zapnutej aktualizácii'],
  ])('compares latitude %s with the lamp in the inventory', (latitude, action, reason) => {
    expect(planRow(row(1, 'A', latitude), { id: 7, latitude: 48.7, longitude: 21.2 })).toEqual({
      action,
      existingId: 7,
      code: null,
      reason,
    });
  });

  it('keeps the warning beside the reason, or alone for a new lamp', () => {
    const warned = row(1, 'A', 48.7, { warning: 'Mimo Košíc' });
    expect(planRow(warned, undefined).reason).toBe('Mimo Košíc');
    expect(planRow(warned, { id: 7, latitude: 48.7, longitude: 21.2 }).reason).toBe(
      'Svetelný bod už existuje s rovnakými súradnicami. Mimo Košíc',
    );
  });

  it('leaves out a placeholder row with its own explanation', () => {
    expect(
      planRow(
        { rowIndex: 1, inventoryNumber: '', payload: null, skip: true, errorCode: 'placeholder_id', message: 'ID' },
        undefined,
      ),
    ).toEqual({ action: 'skip', existingId: null, code: 'placeholder_id', reason: 'ID' });
  });
});
