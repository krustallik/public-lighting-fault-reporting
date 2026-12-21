import fs from 'node:fs';
import type { PoolClient } from 'pg';
import { canonicalizeInventoryNumber } from '../domain/inventoryIdentity.js';
import { AppError } from '../utils/AppError.js';
import { parseCsvRecords } from './csvRecords.js';
import type { ParsedImportRow } from './streetLightsImport.service.js';

export interface GisplanLamp {
  inventoryNumber: string;
  latitude: number;
  longitude: number;
}

export type GisplanSkipReason =
  | 'placeholder_id'
  | 'missing_id'
  | 'invalid_coordinates'
  | 'duplicate_id'
  | 'malformed_record';

export interface GisplanSkippedRow {
  /** 1-based row number in the source file; the header is row 1. */
  row: number;
  reason: GisplanSkipReason;
}

const ID_COLUMN = 'cislo___04';
const LAT_COLUMN = 'LAT';
const LON_COLUMN = 'LON';
const PLACEHOLDER_ID = 'ID';

function parseCoordinate(raw: string, limit: number): number | null {
  const text = raw.trim().replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
}

interface GisplanScanRow {
  /** 1-based data row (header excluded). */
  dataRow: number;
  lamp?: GisplanLamp;
  reason?: GisplanSkipReason;
}

function scanGisplanCsv(text: string, dedupe: boolean): GisplanScanRow[] {
  const records = parseCsvRecords(text.replace(/^\uFEFF/, ''), ';');
  const headers = (records[0] ?? []).map((cell) => cell.trim());
  const idIndex = headers.indexOf(ID_COLUMN);
  const latIndex = headers.indexOf(LAT_COLUMN);
  const lonIndex = headers.indexOf(LON_COLUMN);
  if (idIndex < 0 || latIndex < 0 || lonIndex < 0) {
    throw new AppError(400, `Súbor GISPLAN musí obsahovať stĺpce ${ID_COLUMN}, ${LAT_COLUMN} a ${LON_COLUMN}`);
  }
  if (records.length < 2) throw new AppError(400, 'Súbor GISPLAN neobsahuje žiadne dátové riadky');

  const rows: GisplanScanRow[] = [];
  const seen = new Set<string>();
  for (let index = 1; index < records.length; index += 1) {
    const record = records[index];
    if (record.length !== headers.length) { rows.push({ dataRow: index, reason: 'malformed_record' }); continue; }
    const inventoryNumber = canonicalizeInventoryNumber(record[idIndex]);
    if (!inventoryNumber) { rows.push({ dataRow: index, reason: 'missing_id' }); continue; }
    if (inventoryNumber === PLACEHOLDER_ID) { rows.push({ dataRow: index, reason: 'placeholder_id' }); continue; }
    const latitude = parseCoordinate(record[latIndex], 90);
    const longitude = parseCoordinate(record[lonIndex], 180);
    if (latitude === null || longitude === null) { rows.push({ dataRow: index, reason: 'invalid_coordinates' }); continue; }
    if (dedupe) {
      if (seen.has(inventoryNumber)) { rows.push({ dataRow: index, reason: 'duplicate_id' }); continue; }
      seen.add(inventoryNumber);
    }
    rows.push({ dataRow: index, lamp: { inventoryNumber, latitude, longitude } });
  }
  return rows;
}

/**
 * Reads the GISPLAN streetlight export (`;` separated, decimal comma, WGS84 `LAT`/`LON`).
 * Only the pole id and coordinates are kept; every other column is ignored.
 */
export function parseGisplanCsv(text: string): { lamps: GisplanLamp[]; skipped: GisplanSkippedRow[] } {
  const lamps: GisplanLamp[] = [];
  const skipped: GisplanSkippedRow[] = [];
  for (const row of scanGisplanCsv(text, true)) {
    if (row.lamp) lamps.push(row.lamp);
    // The reported row number is the file row, where the header is row 1.
    else skipped.push({ row: row.dataRow + 1, reason: row.reason! });
  }
  return { lamps, skipped };
}

/** True when the first line looks like a GISPLAN export, so the admin import can read it as is. */
export function isGisplanCsv(text: string): boolean {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const headers = firstLine.split(';').map((cell) => cell.trim());
  return headers.includes(ID_COLUMN) && headers.includes(LAT_COLUMN) && headers.includes(LON_COLUMN);
}

const GISPLAN_SKIP_MESSAGES: Record<GisplanSkipReason, string> = {
  placeholder_id: 'Zástupné číslo „ID“ namiesto čísla stožiara',
  missing_id: 'Chýba číslo stožiara',
  invalid_coordinates: 'Neplatné súradnice',
  duplicate_id: 'Číslo stožiara sa v súbore opakuje',
  malformed_record: 'Riadok má iný počet stĺpcov než hlavička',
};

/** GISPLAN rows in the shape of the admin import preview (duplicates are resolved by the preview itself). */
export function parseGisplanImportRows(text: string): ParsedImportRow[] {
  return scanGisplanCsv(text, false).map((row): ParsedImportRow => {
    if (row.lamp) {
      const { inventoryNumber, latitude, longitude } = row.lamp;
      return {
        rowIndex: row.dataRow,
        inventoryNumber,
        payload: { inventory_number: inventoryNumber, latitude, longitude },
      };
    }
    return {
      rowIndex: row.dataRow,
      inventoryNumber: '',
      payload: null,
      errorCode: row.reason!,
      message: GISPLAN_SKIP_MESSAGES[row.reason!],
    };
  });
}

export interface GisplanImportReport {
  created: number;
  unchanged: number;
  updated: number;
  removed: number;
}

export interface GisplanImportOptions {
  /** false = dry run: compute the report and write nothing. */
  apply: boolean;
  /** true = also delete every lamp that is not in the input; requires an existing backup file. */
  replace: boolean;
  backupPath?: string;
}

const IMPORT_ACTOR = 'system:gisplan-import';
const COORDINATE_EPSILON = 1e-9;

interface ExistingLamp { id: number; inventory_number: string; latitude: number; longitude: number }

async function audit(
  client: PoolClient,
  action: 'create' | 'update' | 'delete',
  entityId: number,
  inventoryNumber: string,
  changedFields: Record<string, unknown>
): Promise<void> {
  await client.query(
    `INSERT INTO inventory_audit_events
       (actor_admin_id, actor_username_snapshot, entity_id_snapshot, inventory_number_snapshot, action, changed_fields)
     VALUES (NULL, $1, $2, $3, $4, $5)`,
    [IMPORT_ACTOR, entityId, inventoryNumber, action, JSON.stringify(changedFields)]
  );
}

/**
 * Applies a parsed GISPLAN lamp list. Re-running the same list is a no-op (everything `unchanged`).
 * With `replace` every lamp that is not in the list is deleted, but only when a backup file exists.
 */
export async function importGisplanLamps(
  client: PoolClient,
  lamps: GisplanLamp[],
  options: GisplanImportOptions
): Promise<GisplanImportReport> {
  if (options.apply && options.replace && (!options.backupPath || !fs.existsSync(options.backupPath))) {
    throw new AppError(400, 'Replacing the inventory requires an existing backup file (npm run lights:backup-legacy).');
  }

  const report: GisplanImportReport = { created: 0, unchanged: 0, updated: 0, removed: 0 };
  if (options.apply) await client.query('BEGIN');
  try {
    const { rows } = await client.query<{ id: number; inventory_number: string; latitude: string; longitude: string }>(
      `SELECT id, inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude FROM light_points`
    );
    const existing = new Map<string, ExistingLamp>(rows.map((row) => [
      row.inventory_number,
      { id: row.id, inventory_number: row.inventory_number, latitude: Number(row.latitude), longitude: Number(row.longitude) },
    ]));
    const incoming = new Set<string>();

    for (const lamp of lamps) {
      incoming.add(lamp.inventoryNumber);
      const current = existing.get(lamp.inventoryNumber);
      if (!current) {
        report.created += 1;
        if (options.apply) {
          const inserted = await client.query<{ id: number }>(
            `INSERT INTO light_points (inventory_number, geom)
             VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)) RETURNING id`,
            [lamp.inventoryNumber, lamp.longitude, lamp.latitude]
          );
          await audit(client, 'create', inserted.rows[0].id, lamp.inventoryNumber, {
            inventory_number: { before: null, after: lamp.inventoryNumber },
            longitude: { before: null, after: lamp.longitude },
            latitude: { before: null, after: lamp.latitude },
          });
        }
        continue;
      }
      const same = Math.abs(current.latitude - lamp.latitude) < COORDINATE_EPSILON
        && Math.abs(current.longitude - lamp.longitude) < COORDINATE_EPSILON;
      if (same) { report.unchanged += 1; continue; }
      report.updated += 1;
      if (options.apply) {
        await client.query(
          `UPDATE light_points SET geom = ST_SetSRID(ST_MakePoint($2, $3), 4326), updated_at = NOW() WHERE id = $1`,
          [current.id, lamp.longitude, lamp.latitude]
        );
        await audit(client, 'update', current.id, lamp.inventoryNumber, {
          longitude: { before: current.longitude, after: lamp.longitude },
          latitude: { before: current.latitude, after: lamp.latitude },
        });
      }
    }

    if (options.replace) {
      for (const current of existing.values()) {
        if (incoming.has(current.inventory_number)) continue;
        report.removed += 1;
        if (options.apply) {
          await audit(client, 'delete', current.id, current.inventory_number, {
            inventory_number: { before: current.inventory_number, after: null },
          });
          await client.query('DELETE FROM light_points WHERE id = $1', [current.id]);
        }
      }
    }
    if (options.apply) await client.query('COMMIT');
    return report;
  } catch (error) {
    if (options.apply) {
      try { await client.query('ROLLBACK'); } catch { /* keep the original failure */ }
    }
    throw error;
  }
}
