import { COORDINATE_TOLERANCE_DEGREES } from '../../domain/inventoryIdentity.js';
import type { ImportAction, ParsedImportRow } from './types.js';

interface Position {
  latitude: number;
  longitude: number;
}

export interface ExistingLamp extends Position {
  id: number;
}

/** What the import would do with one row of the file. */
export interface PlannedRow {
  action: ImportAction;
  existingId: number | null;
  code: string | null;
  reason: string | null;
}

const samePosition = (a: Position, b: Position) =>
  Math.abs(a.latitude - b.latitude) <= COORDINATE_TOLERANCE_DEGREES &&
  Math.abs(a.longitude - b.longitude) <= COORDINATE_TOLERANCE_DEGREES;

/** Short distances only, so a flat projection is exact enough. */
function describeDistance(a: Position, b: Position): string {
  const metres = Math.hypot(
    (a.latitude - b.latitude) * 111_320,
    (a.longitude - b.longitude) * 111_320 * Math.cos((a.latitude * Math.PI) / 180),
  );
  if (metres < 1) return 'menej ako 1 m';
  return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1).replace('.', ',')} km`;
}

/**
 * A number repeated at the same place counts once; repeated at different places, all its rows are errors.
 * Only usable rows take part: a broken twin reports its own problem and does not block the good one.
 */
export function markDuplicates(rows: readonly ParsedImportRow[]): ParsedImportRow[] {
  const groups = new Map<string, ParsedImportRow[]>();
  for (const row of rows) {
    if (!row.payload) continue;
    const group = groups.get(row.inventoryNumber);
    if (group) group.push(row);
    else groups.set(row.inventoryNumber, [row]);
  }

  return rows.map((row) => {
    const group = row.payload ? groups.get(row.inventoryNumber)! : [];
    if (group.length < 2) return row;
    const [first] = group;
    if (group.every((other) => samePosition(other.payload!, first.payload!))) {
      return row === first ? row : { ...row, duplicateOf: first.rowIndex };
    }
    const lines = group.map((other) => other.rowIndex);
    const listed = `${lines.slice(0, 5).join(', ')}${lines.length > 5 ? ', …' : ''}`;
    return {
      ...row,
      payload: null,
      errorCode: 'conflicting_duplicate_inventory_number',
      message: `Číslo stožiara sa v súbore opakuje s rozdielnymi súradnicami (riadky ${listed})`,
    };
  });
}

function planLamp(position: Position, existing: ExistingLamp | undefined): PlannedRow {
  if (!existing) return { action: 'create', existingId: null, code: null, reason: null };
  if (samePosition(existing, position)) {
    return {
      action: 'unchanged',
      existingId: existing.id,
      code: null,
      reason: 'Svetelný bod už existuje s rovnakými súradnicami',
    };
  }
  return {
    action: 'update',
    existingId: existing.id,
    code: null,
    reason: `Poloha sa líši o ${describeDistance(existing, position)}; prepíše sa iba pri zapnutej aktualizácii`,
  };
}

/** Decides one row that went through `markDuplicates`, given the lamp that already has its number. */
export function planRow(row: ParsedImportRow, existing: ExistingLamp | undefined): PlannedRow {
  if (row.skip) {
    return { action: 'skip', existingId: null, code: row.errorCode ?? 'skipped', reason: row.message ?? null };
  }
  if (row.duplicateOf !== undefined) {
    return {
      action: 'skip',
      existingId: null,
      code: 'duplicate_in_same_import',
      reason: `Duplicita riadku ${row.duplicateOf}`,
    };
  }
  if (row.errorCode || !row.payload) {
    return {
      action: 'error',
      existingId: null,
      code: row.errorCode ?? 'invalid_row',
      reason: row.message ?? 'Neplatný riadok',
    };
  }
  const plan = planLamp(row.payload, existing);
  if (!row.warning) return plan;
  return { ...plan, reason: plan.reason ? `${plan.reason}. ${row.warning}` : row.warning };
}
