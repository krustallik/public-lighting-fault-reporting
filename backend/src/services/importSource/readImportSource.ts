import { AppError } from '../../utils/AppError.js';
import type { ColumnMapping } from './columns.js';
import { decodeImportBuffer } from './decode.js';
import { readCsv } from './readCsv.js';
import { readJson } from './readJson.js';
import type { ReadResult } from './readResult.js';

export type { ColumnMapping } from './columns.js';
export const MAX_IMPORT_FILE_BYTES = 16 * 1024 * 1024;

/** Reads the rows of an uploaded CSV, JSON or GeoJSON file; the content decides, not only the name. */
export function readImportSource(buffer: Buffer, filename: string, chosen?: ColumnMapping, mimetype = ''): ReadResult {
  if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) throw new AppError(413, 'Súbor presahuje limit 16 MiB');
  const { text, encoding } = decodeImportBuffer(buffer);
  if (!text.trim()) throw new AppError(400, 'Súbor je prázdny');
  const name = filename.toLowerCase();
  const isJson = mimetype.includes('json') || name.endsWith('.json') || name.endsWith('.geojson')
    || /^\s*[[{]/.test(text);
  return isJson ? readJson(text, encoding, chosen) : readCsv(text, encoding, chosen);
}
