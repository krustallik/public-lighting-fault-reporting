import { AppError } from '../utils/AppError.js';

/** Parse RFC-style quoted CSV records, including embedded CR/LF and doubled quotes. */
export function parseCsvRecords(text: string, delimiter = ',', maxRecords = Infinity): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  let closedQuote = false;
  let line = 1;
  let quotedSince = 1;
  const finishCell = () => {
    record.push(cell);
    cell = '';
    closedQuote = false;
  };
  const finishRecord = () => {
    finishCell();
    if (!(record.length === 1 && record[0].trim() === '')) records.push(record);
    record = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n' || (ch === '\r' && text[i + 1] !== '\n')) line += 1;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
        closedQuote = true;
      } else cell += ch;
      continue;
    }
    if (closedQuote && ch !== delimiter && ch !== '\r' && ch !== '\n' && ch !== ' ' && ch !== '\t') {
      throw new AppError(400, `Chybné úvodzovky v CSV (riadok ${line})`);
    }
    if (ch === '"' && cell.length === 0) {
      quoted = true;
      quotedSince = line;
      continue;
    }
    if (ch === delimiter) {
      finishCell();
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      finishRecord();
      if (records.length >= maxRecords) return records;
      continue;
    }
    if (!closedQuote) cell += ch;
  }
  if (quoted) throw new AppError(400, `Neukončené úvodzovky v CSV (riadok ${quotedSince})`);
  if (cell.length || record.length || closedQuote) finishRecord();
  return records;
}
