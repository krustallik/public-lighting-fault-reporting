import { parseCsvRecords } from '../csvRecords.js';
import { detectColumns } from './columns.js';
import { DELIMITERS, isComplete, type ImportDelimiter } from './readResult.js';

export const isBlank = (record: string[]) => record.every((cell) => !cell.trim());

function tryParse(text: string, delimiter: string, maxRecords?: number): string[][] | undefined {
  try {
    return parseCsvRecords(text, delimiter, maxRecords).filter((record) => !isBlank(record));
  } catch {
    return undefined;
  }
}

/** The delimiter that splits the start of the file into recognised, or at least regular, columns. */
export function detectDelimiter(text: string): ImportDelimiter {
  // Line by line first: broken quoting further down must not change which delimiter is read.
  const lines = text.slice(0, 64 * 1024).split(/\r\n|\r|\n/, 10);
  for (const line of lines) {
    const named = DELIMITERS.find((delimiter) => isComplete(detectColumns(tryParse(line, delimiter)?.[0] ?? [])));
    if (named) return named;
  }

  let best: { delimiter: ImportDelimiter; score: number } = { delimiter: ',', score: 0 };
  for (const delimiter of DELIMITERS) {
    const widths = (tryParse(text, delimiter, 20) ?? []).map((record) => record.length);
    const frequency = (width: number) => widths.filter((other) => other === width).length;
    const modal = widths.reduce((a, b) => (frequency(b) > frequency(a) ? b : a), 0);
    if (modal < 2) continue;
    const score = modal * (frequency(modal) / widths.length) * (widths[0] === modal ? 1 : 0.5);
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}
