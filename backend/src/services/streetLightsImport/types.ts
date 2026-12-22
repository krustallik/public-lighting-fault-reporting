interface ImportPayload {
  inventory_number: string;
  latitude: number;
  longitude: number;
}

export interface ParsedImportRow {
  rowIndex: number;
  inventoryNumber: string;
  payload: ImportPayload | null;
  errorCode?: string;
  message?: string;
  /** The row of the same file this one repeats. */
  duplicateOf?: number;
  /** Left out on purpose (a placeholder row), not a failure. */
  skip?: boolean;
  /** Importable, but worth a look. */
  warning?: string;
}

export type ImportAction = 'create' | 'update' | 'unchanged' | 'skip' | 'error';

interface ImportRowResult {
  rowIndex: number;
  inventoryNumber: string;
  action: ImportAction;
  message?: string;
  existingId?: number;
  code?: string;
}

export interface ImportPreview {
  previewId: string;
  filename: string;
  totalRows: number;
  results: ImportRowResult[];
  pagination: { page: number; limit: number; totalPages: number };
  summary: { toCreate: number; toUpdate: number; unchanged: number; skipped: number; errors: number };
}

export type ImportPreviewSortBy = 'rowIndex' | 'inventoryNumber' | 'action' | 'message';
export type ImportPreviewSortOrder = 'asc' | 'desc';
