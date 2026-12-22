import { readImportSource } from '../../src/services/importSource/readImportSource.js';
import type { ParsedImportRow } from '../../src/services/streetLightsImport/types.js';

/** The whole import, step by step, for the tests that go through all of it. */
export { confirmImport } from '../../src/services/streetLightsImport/confirmImport.js';
export { getImportBatch, listImportBatchRows } from '../../src/services/streetLightsImport/importBatches.js';
export { buildImportPreview } from '../../src/services/streetLightsImport/importPreview.js';
export { getImportPreviewPage } from '../../src/services/streetLightsImport/previewPage.js';

export function parseImportSource(buffer: Buffer, mimetype: string, originalname: string): ParsedImportRow[] {
  return readImportSource(buffer, originalname, undefined, mimetype).rows;
}
