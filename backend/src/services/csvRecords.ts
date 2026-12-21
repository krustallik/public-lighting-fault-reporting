import { AppError } from '../utils/AppError.js';

/** Parse RFC-style quoted CSV records, including embedded CR/LF and doubled quotes. */
export function parseCsvRecords(text: string, delimiter = ','): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  let closedQuote = false;
  const finishCell = () => { record.push(cell); cell = ''; closedQuote = false; };
  const finishRecord = () => {
    finishCell();
    if (!(record.length === 1 && record[0].trim() === '')) records.push(record);
    record = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') { quoted = false; closedQuote = true; }
      else cell += ch;
      continue;
    }
    if (closedQuote && ch !== delimiter && ch !== '\r' && ch !== '\n' && ch !== ' ' && ch !== '\t') {
      throw new AppError(400, 'Malformed quoted CSV field');
    }
    if (ch === '"' && cell.length === 0) { quoted = true; continue; }
    if (ch === delimiter) { finishCell(); continue; }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      finishRecord();
      continue;
    }
    if (!closedQuote) cell += ch;
  }
  if (quoted) throw new AppError(400, 'Unclosed quoted CSV field');
  if (cell.length || record.length || closedQuote) finishRecord();
  return records;
}
