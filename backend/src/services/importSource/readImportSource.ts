import { AppError } from '../../utils/AppError.js';
import { parseCsvRecords } from '../csvRecords.js';
import type { ParsedImportRow } from '../streetLightsImport.service.js';
import { detectColumns, type ColumnMapping } from './columns.js';
import { decodeImportBuffer, type ImportEncoding } from './decode.js';
import { buildRow, failedRow } from './rows.js';

export type { ColumnMapping } from './columns.js';
export const MAX_IMPORT_FILE_BYTES = 16 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 50_000;

const DELIMITERS = [';', ',', '\t', '|'] as const;
export type ImportDelimiter = typeof DELIMITERS[number];

/** What the reader found, shown to the admin next to the preview. */
export interface ImportDetection {
  format: 'csv' | 'json' | 'geojson';
  encoding: ImportEncoding;
  delimiter?: ImportDelimiter;
  columns: string[];
  mapping: ColumnMapping;
}

/** The columns could not be recognised; the admin has to pick them. */
export class ImportColumnsError extends AppError {
  constructor(columns: string[], sample: string[][]) {
    super(422, 'Stĺpce s číslom stožiara, zemepisnou šírkou a dĺžkou sa nepodarilo rozpoznať. Vyberte ich ručne.', {
      code: 'IMPORT_COLUMNS_UNKNOWN',
      details: { columns, sample },
    });
  }
}

type ReadResult = { rows: ParsedImportRow[]; detected: ImportDetection };

const complete = (mapping: ColumnMapping) => mapping.number >= 0 && mapping.latitude >= 0 && mapping.longitude >= 0;

function assertMapping(columnCount: number, needed: number[]): void {
  if (needed.some((index) => !Number.isSafeInteger(index) || index < 0 || index >= columnCount)
    || new Set(needed).size !== needed.length) {
    throw new AppError(400, 'Neplatný výber stĺpcov');
  }
}

function assertRowCount(count: number): void {
  if (count === 0) throw new AppError(400, 'Súbor neobsahuje žiadne dátové riadky');
  if (count > MAX_IMPORT_ROWS) throw new AppError(413, `Súbor presahuje limit ${MAX_IMPORT_ROWS} riadkov`);
}

const isBlank = (record: string[]) => record.every((cell) => !cell.trim());

function tryParse(text: string, delimiter: string, maxRecords?: number): string[][] | undefined {
  try {
    return parseCsvRecords(text, delimiter, maxRecords).filter((record) => !isBlank(record));
  } catch {
    return undefined;
  }
}

/** The delimiter that splits the start of the file into recognised, or at least regular, columns. */
function detectDelimiter(text: string): ImportDelimiter {
  // Line by line first: broken quoting further down must not change which delimiter is read.
  const lines = text.slice(0, 64 * 1024).split(/\r\n|\r|\n/, 10);
  for (const line of lines) {
    const named = DELIMITERS.find((delimiter) => complete(detectColumns(tryParse(line, delimiter)?.[0] ?? [])));
    if (named) return named;
  }

  let best: { delimiter: ImportDelimiter; score: number } = { delimiter: ',', score: 0 };
  for (const delimiter of DELIMITERS) {
    const widths = (tryParse(text, delimiter, 20) ?? []).map((record) => record.length);
    const frequency = (width: number) => widths.filter((other) => other === width).length;
    const modal = widths.reduce((a, b) => frequency(b) > frequency(a) ? b : a, 0);
    if (modal < 2) continue;
    const score = modal * (frequency(modal) / widths.length) * (widths[0] === modal ? 1 : 0.5);
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

function readCsv(input: string, encoding: ImportEncoding, chosen?: ColumnMapping): ReadResult {
  let text = input;
  const separatorLine = /^sep=(.)\r?\n/i.exec(text);
  const declared = DELIMITERS.find((delimiter) => delimiter === separatorLine?.[1]);
  if (separatorLine) text = text.slice(separatorLine[0].length);
  const delimiter = declared ?? detectDelimiter(text);
  const records = parseCsvRecords(text, delimiter).filter((record) => !isBlank(record));
  if (!records.length) throw new AppError(400, 'Súbor neobsahuje žiadne dátové riadky');

  // A title line may sit above the header.
  let headerAt = records.slice(0, 10).findIndex((record) => complete(detectColumns(record)));
  let header = records[Math.max(headerAt, 0)].map((cell, index) => cell.trim() || `Stĺpec ${index + 1}`);
  let firstData = Math.max(headerAt, 0) + 1;
  let mapping = detectColumns(header);

  if (chosen) {
    assertMapping(header.length, [chosen.number, chosen.latitude, chosen.longitude]);
    mapping = chosen;
    const looksLikeCoordinate = (index: number) => /^\s*-?\d+([.,]\d+)?\s*$/.test(records[0][index] ?? '');
    if (headerAt < 0 && looksLikeCoordinate(chosen.latitude) && looksLikeCoordinate(chosen.longitude)) {
      header = records[0].map((_cell, index) => `Stĺpec ${index + 1}`);
      firstData = 0;
      headerAt = 0;
    }
  } else if (!complete(mapping)) {
    throw new ImportColumnsError(header, records.slice(firstData, firstData + 3));
  }

  const data = records.slice(firstData);
  assertRowCount(data.length);
  const rows = data.map((values, index) => {
    const surplusOnlyBlanks = values.length > header.length && isBlank(values.slice(header.length));
    if (values.length !== header.length && !surplusOnlyBlanks) {
      return failedRow(index + 1, 'malformed_record',
        `Riadok má iný počet stĺpcov než hlavička (${values.length} namiesto ${header.length})`);
    }
    return buildRow(index + 1, values[mapping.number], values[mapping.latitude], values[mapping.longitude]);
  });
  return { rows, detected: { format: 'csv', encoding, delimiter, columns: header, mapping } };
}

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function keysOf(objects: unknown[]): string[] {
  const keys = new Set<string>();
  for (const object of objects) if (isObject(object)) for (const key of Object.keys(object)) keys.add(key);
  return [...keys];
}

function sampleOf(objects: unknown[], columns: string[]): string[][] {
  return objects.slice(0, 3).map((object) => columns.map((key) => {
    const value = isObject(object) ? object[key] : undefined;
    return value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  }));
}

/** Items may spell their keys differently, so names are resolved per item unless the admin chose them. */
function keyResolver(columns: string[], chosen?: ColumnMapping) {
  return (item: JsonObject): Partial<Record<keyof ColumnMapping, string>> => {
    const keys = chosen ? columns : Object.keys(item);
    const mapping = chosen ?? detectColumns(keys);
    return { number: keys[mapping.number], latitude: keys[mapping.latitude], longitude: keys[mapping.longitude] };
  };
}

function readJson(text: string, encoding: ImportEncoding, chosen?: ColumnMapping): ReadResult {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new AppError(400, 'Súbor nie je platný JSON'); }

  if (isObject(parsed) && ('features' in parsed || parsed.type === 'FeatureCollection')) {
    return readGeoJson(parsed.features, encoding, chosen);
  }
  const items: unknown = Array.isArray(parsed) ? parsed
    : isObject(parsed) && Array.isArray(parsed.items) ? parsed.items
      : isObject(parsed) && Array.isArray(parsed.data) ? parsed.data
        : isObject(parsed) ? [parsed] : undefined;
  if (!Array.isArray(items)) throw new AppError(400, 'Nepodporovaná štruktúra JSON súboru');
  assertRowCount(items.length);

  const columns = keysOf(items);
  const resolve = keyResolver(columns, chosen);
  if (chosen) assertMapping(columns.length, [chosen.number, chosen.latitude, chosen.longitude]);
  else if (!items.some((item) => isObject(item) && complete(detectColumns(Object.keys(item))))) {
    // A file that has none of the names at all is a question for the admin, not thousands of row errors.
    const found = detectColumns(columns);
    if (!complete(found)) throw new ImportColumnsError(columns, sampleOf(items, columns));
  }

  const rows = items.map((item, index) => {
    if (!isObject(item)) return failedRow(index + 1, 'invalid_row', 'Riadok musí byť objekt');
    const keys = resolve(item);
    const value = (key: string | undefined) => key === undefined ? undefined : item[key];
    return buildRow(index + 1, value(keys.number), value(keys.latitude), value(keys.longitude));
  });
  return { rows, detected: { format: 'json', encoding, columns, mapping: chosen ?? detectColumns(columns) } };
}

function readGeoJson(features: unknown, encoding: ImportEncoding, chosen?: ColumnMapping): ReadResult {
  if (!Array.isArray(features)) throw new AppError(400, 'GeoJSON FeatureCollection musí obsahovať pole features');
  assertRowCount(features.length);
  const properties = features.map((feature) => isObject(feature) && isObject(feature.properties) ? feature.properties : {});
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
    return buildRow(index + 1, key === undefined ? undefined : properties[index][key],
      geometry.coordinates[1], geometry.coordinates[0]);
  });
  const number = chosen?.number ?? detectColumns(columns).number;
  return { rows, detected: { format: 'geojson', encoding, columns, mapping: { number, latitude: -1, longitude: -1 } } };
}

export function readImportSource(buffer: Buffer, filename: string, chosen?: ColumnMapping, mimetype = ''): ReadResult {
  if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) throw new AppError(413, 'Súbor presahuje limit 16 MiB');
  const { text, encoding } = decodeImportBuffer(buffer);
  if (!text.trim()) throw new AppError(400, 'Súbor je prázdny');
  const name = filename.toLowerCase();
  const isJson = mimetype.includes('json') || name.endsWith('.json') || name.endsWith('.geojson')
    || /^\s*[[{]/.test(text);
  return isJson ? readJson(text, encoding, chosen) : readCsv(text, encoding, chosen);
}
