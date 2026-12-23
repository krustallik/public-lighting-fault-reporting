import { AppError } from '../../utils/AppError.js';
import type { ParsedImportRow } from '../streetLightsImport/types.js';
import type { ColumnMapping } from './columns.js';
import type { ImportEncoding } from './decode.js';

export const MAX_IMPORT_ROWS = 50_000;

export const DELIMITERS = [';', ',', '\t', '|'] as const;
export type ImportDelimiter = (typeof DELIMITERS)[number];

/** What the reader found, shown to the admin next to the preview. */
interface ImportDetection {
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

export type ReadResult = { rows: ParsedImportRow[]; detected: ImportDetection };

export const isComplete = (mapping: ColumnMapping) =>
  mapping.number >= 0 && mapping.latitude >= 0 && mapping.longitude >= 0;

export function assertMapping(columnCount: number, needed: number[]): void {
  if (
    needed.some((index) => !Number.isSafeInteger(index) || index < 0 || index >= columnCount) ||
    new Set(needed).size !== needed.length
  ) {
    throw new AppError(400, 'Neplatný výber stĺpcov');
  }
}

export function assertRowCount(count: number): void {
  if (count === 0) throw new AppError(400, 'Súbor neobsahuje žiadne dátové riadky');
  if (count > MAX_IMPORT_ROWS) throw new AppError(413, `Súbor presahuje limit ${MAX_IMPORT_ROWS} riadkov`);
}
