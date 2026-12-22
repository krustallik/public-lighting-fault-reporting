import type { ImportDetection } from '@admin/types/admin';
import type { ColumnQuestion } from './ImportColumnPicker';

/** The server's limit. A larger upload is cut off on the way, and the browser then waits for an answer forever. */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;

const FORMAT_NAMES = { csv: 'CSV', json: 'JSON', geojson: 'GeoJSON' };
const DELIMITER_NAMES: Record<string, string> = {
  ';': 'bodkočiarka',
  ',': 'čiarka',
  '\t': 'tabulátor',
  '|': 'zvislá čiara',
};
const ENCODING_NAMES: Record<string, string> = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16',
  'utf-16be': 'UTF-16',
  'windows-1250': 'Windows-1250',
};

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** What the server understood from the file, in one line. */
export function describeDetection({ format, delimiter, encoding, columns, mapping }: ImportDetection): string {
  const number = columns[mapping.number];
  const latitude = columns[mapping.latitude];
  const longitude = columns[mapping.longitude];
  return [
    FORMAT_NAMES[format],
    delimiter && `oddeľovač: ${DELIMITER_NAMES[delimiter]}`,
    ENCODING_NAMES[encoding],
    number && `číslo: ${number}`,
    latitude && `šírka: ${latitude}`,
    longitude && `dĺžka: ${longitude}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The server could not recognise the columns and sent them back for the admin to choose. */
export function columnQuestionFrom(error: unknown, fileName: string): ColumnQuestion | null {
  const { code, details } = (error ?? {}) as { code?: string; details?: { columns: string[]; sample: string[][] } };
  if (code !== 'IMPORT_COLUMNS_UNKNOWN' || !details) return null;
  return {
    ...details,
    mapping: { number: -1, latitude: -1, longitude: -1 },
    numberOnly: fileName.toLowerCase().endsWith('.geojson'),
  };
}
