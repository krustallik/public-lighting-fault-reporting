import { AppError } from '../../utils/AppError.js';
import { parseCsvRecords } from '../csvRecords.js';
import { detectColumns, type ColumnMapping } from './columns.js';
import type { ImportEncoding } from './decode.js';
import { detectDelimiter, isBlank } from './delimiter.js';
import {
  assertMapping,
  assertRowCount,
  DELIMITERS,
  ImportColumnsError,
  isComplete,
  MAX_IMPORT_ROWS,
  type ReadResult,
} from './readResult.js';
import { buildRow, failedRow } from './rows.js';

export function readCsv(input: string, encoding: ImportEncoding, chosen?: ColumnMapping): ReadResult {
  let text = input;
  const separatorLine = /^sep=(.)\r?\n/i.exec(text);
  const declared = DELIMITERS.find((delimiter) => delimiter === separatorLine?.[1]);
  if (separatorLine) text = text.slice(separatorLine[0].length);
  const delimiter = declared ?? detectDelimiter(text);
  // A few more than allowed: the title and the header. Reading stops there, however long the file is.
  const maxRecords = MAX_IMPORT_ROWS + 20;
  const everyRecord = parseCsvRecords(text, delimiter, maxRecords);
  if (everyRecord.length >= maxRecords) assertRowCount(everyRecord.length);
  const records = everyRecord.filter((record) => !isBlank(record));
  if (!records.length) throw new AppError(400, 'Súbor neobsahuje žiadne dátové riadky');

  // A title line may sit above the header.
  const headerAt = records.slice(0, 10).findIndex((record) => isComplete(detectColumns(record)));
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
    }
  } else if (!isComplete(mapping)) {
    throw new ImportColumnsError(header, records.slice(firstData, firstData + 3));
  }

  const data = records.slice(firstData);
  assertRowCount(data.length);
  const rows = data.map((values, index) => {
    const surplusOnlyBlanks = values.length > header.length && isBlank(values.slice(header.length));
    if (values.length !== header.length && !surplusOnlyBlanks) {
      return failedRow(
        index + 1,
        'malformed_record',
        `Riadok má iný počet stĺpcov než hlavička (${values.length} namiesto ${header.length})`,
      );
    }
    return buildRow(index + 1, values[mapping.number], values[mapping.latitude], values[mapping.longitude]);
  });
  return { rows, detected: { format: 'csv', encoding, delimiter, columns: header, mapping } };
}
