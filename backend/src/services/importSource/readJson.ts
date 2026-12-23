import { AppError } from '../../utils/AppError.js';
import { MAX_COLUMNS } from '../csvRecords.js';
import { assertModestJson } from './assertModestJson.js';
import { detectColumns, type ColumnMapping } from './columns.js';
import type { ImportEncoding } from './decode.js';
import { assertMapping, assertRowCount, ImportColumnsError, isComplete, type ReadResult } from './readResult.js';
import { buildRow, failedRow } from './rows.js';

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function keysOf(objects: unknown[]): string[] {
  const keys = new Set<string>();
  for (const object of objects) if (isObject(object)) for (const key of Object.keys(object)) keys.add(key);
  if (keys.size > MAX_COLUMNS) throw new AppError(400, 'Súbor má priveľa stĺpcov');
  return [...keys];
}

function sampleOf(objects: unknown[], columns: string[]): string[][] {
  return objects.slice(0, 3).map((object) =>
    columns.map((key) => {
      const value = isObject(object) ? object[key] : undefined;
      return value === undefined || value === null
        ? ''
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
    }),
  );
}

/** Items may spell their keys differently, so names are resolved per item unless the admin chose them. */
function keyResolver(columns: string[], chosen?: ColumnMapping) {
  return (item: JsonObject): Partial<Record<keyof ColumnMapping, string>> => {
    const keys = chosen ? columns : Object.keys(item);
    const mapping = chosen ?? detectColumns(keys);
    return { number: keys[mapping.number], latitude: keys[mapping.latitude], longitude: keys[mapping.longitude] };
  };
}

export function readJson(text: string, encoding: ImportEncoding, chosen?: ColumnMapping): ReadResult {
  assertModestJson(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AppError(400, 'Súbor nie je platný JSON');
  }

  if (isObject(parsed) && ('features' in parsed || parsed.type === 'FeatureCollection')) {
    return readGeoJson(parsed.features, encoding, chosen);
  }
  const items: unknown = Array.isArray(parsed)
    ? parsed
    : isObject(parsed) && Array.isArray(parsed.items)
      ? parsed.items
      : isObject(parsed) && Array.isArray(parsed.data)
        ? parsed.data
        : isObject(parsed)
          ? [parsed]
          : undefined;
  if (!Array.isArray(items)) throw new AppError(400, 'Nepodporovaná štruktúra JSON súboru');
  assertRowCount(items.length);

  const columns = keysOf(items);
  const resolve = keyResolver(columns, chosen);
  if (chosen) assertMapping(columns.length, [chosen.number, chosen.latitude, chosen.longitude]);
  else if (!items.some((item) => isObject(item) && isComplete(detectColumns(Object.keys(item))))) {
    // A file that has none of the names at all is a question for the admin, not thousands of row errors.
    const found = detectColumns(columns);
    if (!isComplete(found)) throw new ImportColumnsError(columns, sampleOf(items, columns));
  }

  const rows = items.map((item, index) => {
    if (!isObject(item)) return failedRow(index + 1, 'invalid_row', 'Riadok musí byť objekt');
    const keys = resolve(item);
    const value = (key: string | undefined) => (key === undefined ? undefined : item[key]);
    return buildRow(index + 1, value(keys.number), value(keys.latitude), value(keys.longitude));
  });
  return { rows, detected: { format: 'json', encoding, columns, mapping: chosen ?? detectColumns(columns) } };
}

function readGeoJson(features: unknown, encoding: ImportEncoding, chosen?: ColumnMapping): ReadResult {
  if (!Array.isArray(features)) throw new AppError(400, 'GeoJSON FeatureCollection musí obsahovať pole features');
  assertRowCount(features.length);
  const properties = features.map((feature) =>
    isObject(feature) && isObject(feature.properties) ? feature.properties : {},
  );
  const columns = keysOf(properties);
  if (chosen) assertMapping(columns.length, [chosen.number]);
  else if (detectColumns(columns).number < 0) throw new ImportColumnsError(columns, sampleOf(properties, columns));
  const resolve = keyResolver(columns, chosen);

  const rows = features.map((feature, index) => {
    const geometry = isObject(feature) && isObject(feature.geometry) ? feature.geometry : undefined;
    if (!geometry || geometry.type !== 'Point' || !Array.isArray(geometry.coordinates)) {
      return failedRow(index + 1, 'invalid_geometry', 'Prvok GeoJSON musí obsahovať geometriu typu Point');
    }
    const key = resolve(properties[index]).number;
    return buildRow(
      index + 1,
      key === undefined ? undefined : properties[index][key],
      geometry.coordinates[1],
      geometry.coordinates[0],
    );
  });
  const number = chosen?.number ?? detectColumns(columns).number;
  return { rows, detected: { format: 'geojson', encoding, columns, mapping: { number, latitude: -1, longitude: -1 } } };
}
