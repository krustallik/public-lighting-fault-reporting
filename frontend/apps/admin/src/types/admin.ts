export interface AdminUser {
  id: number;
  username: string;
  fullName: string | null;
  /** The first administrator, who manages the accounts of the others. */
  isMain: boolean;
}

export interface AdminAccount extends AdminUser {
  createdAt: string;
}

/** A lamp is its city pole ID and coordinates; nothing else is stored. */
export interface AdminStreetLightRow {
  id: number;
  inventory_number: string;
  latitude: string;
  longitude: string;
  created_at: string;
  updated_at: string;
  /** Only present in the list response: reports for this lamp in the requested period. */
  report_count?: number;
  last_report?: string | null;
}

export interface AdminStreetLight {
  id: number;
  inventoryNumber: string;
  latitude: number;
  longitude: number;
  createdAt: string;
  updatedAt: string;
  reportCount: number;
  lastReport: string | null;
}

export type StreetLightReportPeriod = 'all' | '24h' | '7d' | '30d' | '90d';

export interface StreetLightsListParams {
  page?: number;
  limit?: number;
  search?: string;
  signal?: AbortSignal;
  sortBy?: 'id' | 'inventory_number' | 'created_at' | 'updated_at' | 'report_count' | 'last_report';
  sortOrder?: 'asc' | 'desc';
  period?: StreetLightReportPeriod;
  reportedOnly?: boolean;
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

interface ImportRowResult {
  rowIndex: number;
  inventoryNumber: string;
  action: 'create' | 'update' | 'unchanged' | 'skip' | 'error';
  code?: string;
  message?: string;
  existingId?: number;
}

/** Zero-based column positions; -1 means not chosen. */
export interface ImportColumnMapping {
  number: number;
  latitude: number;
  longitude: number;
}

export interface ImportDetection {
  format: 'csv' | 'json' | 'geojson';
  encoding: string;
  delimiter?: string;
  columns: string[];
  mapping: ImportColumnMapping;
}

export interface ImportPreview {
  /** Only in the answer to an upload. */
  detected?: ImportDetection;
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

export interface MailHealth {
  works: boolean;
  from: string;
  error: 'login' | 'connection' | 'other' | null;
}

export interface SmsHealth {
  works: boolean;
  balance: number | null;
  currency: string;
  from: string;
  error: 'auth' | 'credit' | 'connection' | 'other' | null;
}

export interface MapTilesHealth {
  works: boolean;
  provider: string;
  error: 'http' | 'connection' | null;
}

export interface ContactVerificationSettings {
  email: { enabled: boolean; configured: boolean; health: MailHealth | null };
  phone: { enabled: boolean; configured: boolean; health: SmsHealth | null };
  mapTiles?: MapTilesHealth | null;
  alertEmailConfigured?: boolean;
}

export interface EmailVerificationSetting {
  enabled: boolean;
  /** Without a mail server set on the server the switch can only be turned off. */
  mailConfigured: boolean;
}

export interface PhoneVerificationSetting {
  enabled: boolean;
  /** Without an SMS gateway set on the server the switch can only be turned off. */
  smsConfigured: boolean;
}

export interface AusemioForwardingSetting {
  enabled: boolean;
  /** The server itself permits real sending (`AUSEMIO_LIVE_CONFIRM`). Without it the switch cannot be turned on. */
  allowed: boolean;
  target: string;
}

export interface AdminActivityLog {
  id: number;
  action: string;
  entity_type: string | null;
  entity_id: number | null;
  /** The user name, when the entry is about an account. */
  entity_name: string | null;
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
  /** Null once the lamp is deleted. */
  inventory_number: string | null;
  latitude: number | null;
  longitude: number | null;
  automatic_notes: string[];
  /** Null when the report was not sent to the city system. */
  delivery_status: 'sent' | 'unconfirmed' | null;
  /** Stands in the text of the report in AUSEMIO as well. */
  delivery_code: string | null;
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
    reportCount: row.report_count ?? 0,
    lastReport: row.last_report ?? null,
  };
}
