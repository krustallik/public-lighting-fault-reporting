export interface AdminUser {
  id: number;
  username: string;
  fullName: string | null;
}

/** A lamp is its city pole ID and coordinates; nothing else is stored. */
export interface AdminStreetLightRow {
  id: number;
  inventory_number: string;
  latitude: string;
  longitude: string;
  created_at: string;
  updated_at: string;
}

export interface AdminStreetLight {
  id: number;
  inventoryNumber: string;
  latitude: number;
  longitude: number;
  createdAt: string;
  updatedAt: string;
}

export interface StreetLightsListParams {
  page?: number;
  limit?: number;
  search?: string;
  signal?: AbortSignal;
  sortBy?: 'id' | 'inventory_number' | 'created_at' | 'updated_at';
  sortOrder?: 'asc' | 'desc';
}

export interface PaginatedStreetLights {
  items: AdminStreetLightRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface InventoryAuditLog {
  id: number;
  admin_username: string | null;
  entity_id: number;
  inventory_number: string;
  action: string;
  created_at: string;
}

export type ReportAnalyticsPeriod = '24h' | '7d' | '30d' | '90d';

export interface ReportAnalyticsSummary {
  period: ReportAnalyticsPeriod;
  periodStart: string | null;
  periodEnd: string | null;
  totalLocalReports: number;
  assignedToInventoryPoints: number;
  customOrManualReports: number;
  reportsForDeletedPoints: number;
}

export interface ReportAnalyticsRow {
  id: number;
  inventory_number: string;
  report_count: number;
  last_report: string | null;
}

export interface ReportAnalyticsPage {
  items: ReportAnalyticsRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface ImportRowResult {
  rowIndex: number;
  inventoryNumber: string;
  action: 'create' | 'update' | 'unchanged' | 'skip' | 'error';
  code?: string;
  message?: string;
  existingId?: number;
}

export interface ImportPreview {
  previewId: string;
  filename: string;
  totalRows: number;
  results: ImportRowResult[];
  pagination: { page: number; limit: number; totalPages: number };
  summary: {
    toCreate: number;
    toUpdate: number;
    unchanged: number;
    skipped: number;
    errors: number;
  };
}

export interface ImportConfirmResult {
  batchId: number;
  status: string;
  totalRows: number;
}

export interface EmailVerificationSetting {
  enabled: boolean;
  /** Without a Resend API key on the server the switch can only be turned off. */
  resendConfigured: boolean;
}

export interface IntegrationSettings {
  baseUrl: string;
  testMode: boolean;
  submitLocales: string[];
  apiKeyConfigured: boolean;
  fieldMapping: Record<string, string>;
}

export interface AdminActivityLog {
  id: number;
  action: string;
  entity_type: string | null;
  entity_id: number | null;
  details: Record<string, unknown> | null;
  created_at: string;
  admin_username: string | null;
}

export interface PaginatedAdminActivityLogs {
  items: AdminActivityLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface PaginatedInventoryAuditLogs {
  items: InventoryAuditLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface ImportBatchLog {
  id: number;
  filename: string;
  uploaded_by_admin_id: number | null;
  uploaded_by_username: string | null;
  total_rows: number;
  created_rows: number;
  updated_rows: number;
  skipped_rows: number;
  failed_rows: number;
  successful_rows: number;
  applied_rows: number;
  unchanged_rows: number;
  status: string;
  created_at: string;
  queued_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface ImportBatchHistoryPage {
  items: ImportBatchLog[];
  total: number;
  limit: number;
  offset: number;
  page?: number;
  totalPages?: number;
}

export interface ImportBatchRow {
  source_row_number: number;
  inventory_number: string | null;
  outcome: string;
  entity_id: number | null;
  reason_code: string | null;
  safe_reason: string | null;
}

export interface ImportBatchRowPage {
  items: ImportBatchRow[];
  nextCursor: number | null;
}

export interface IntegrationLog {
  id: number;
  reference_code: string | null;
  integration_type: string;
  status: string;
  error_message: string | null;
  created_at: string;
}

export interface FaultReportHistoryRow {
  id: string;
  submitted_at: string;
  service_code: 2;
  fault_type_code: string | null;
  light_point_id: number | null;
  latitude: number | null;
  longitude: number | null;
  automatic_notes: string[];
}

export interface FaultReportHistoryPage {
  items: FaultReportHistoryRow[];
  total: number;
  pagination?: { page: number; limit: number; total: number; totalPages: number };
}

export interface AdminDashboardOverview {
  inventoryTotal: number;
  reports24h: number;
  reports7d: number;
  reports30d: number;
  recent: FaultReportHistoryRow[];
}

export function mapAdminStreetLight(row: AdminStreetLightRow): AdminStreetLight {
  return {
    id: row.id,
    inventoryNumber: row.inventory_number,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
