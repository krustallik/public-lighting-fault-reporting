import type {
  AdminAccount,
  AdminDashboardOverview,
  AdminStreetLightRow,
  AdminUser,
  AusemioForwardingSetting,
  ContactVerificationSettings,
  EmailVerificationSetting,
  FaultReportHistoryPage,
  ImportBatchHistoryPage,
  ImportBatchLog,
  ImportBatchRowPage,
  ImportColumnMapping,
  ImportConfirmResult,
  ImportPreview,
  IntegrationLog,
  PaginatedAdminActivityLogs,
  PaginatedInventoryAuditLogs,
  PaginatedStreetLights,
  PhoneVerificationSetting,
  StreetLightsListParams,
} from '@admin/types/admin';
import { buildQuery, http } from './adminHttp';
import { downloadExport, type ExportFormat } from './downloadExport';

interface PageParams {
  page?: number;
  limit?: number;
  offset?: number;
}
interface LampFields {
  inventoryNumber: string;
  latitude: number;
  longitude: number;
  /** Save the lamp also outside the city, where nobody can report it. */
  allowOutside?: boolean;
}
interface LampChange extends LampFields {
  /** `updated_at` of the lamp the form was filled from; the server refuses to overwrite a newer one. */
  updatedAt: string;
}

const lampBody = ({ inventoryNumber, latitude, longitude, allowOutside, updatedAt }: Partial<LampChange>) => ({
  inventory_number: inventoryNumber,
  latitude,
  longitude,
  allow_outside: allowOutside,
  updated_at: updatedAt,
});

/** Every request the administration sends, by the part of the API it belongs to. */
export const adminApi = {
  login: (username: string, password: string) => http.login<AdminUser>('/admin/auth/login', { username, password }),
  logout: () => http.post<{ message: string }>('/admin/auth/logout', undefined),
  me: () => http.get<AdminUser | null>('/admin/auth/me', { silent: true }),

  listAdminAccounts: () => http.get<AdminAccount[]>('/admin/accounts'),
  createAdminAccount: (account: { username: string; password: string; fullName?: string }) =>
    http.post<{ id: number; username: string }>('/admin/accounts', account),
  changeAdminPassword: (id: number, password: string) => http.put<null>(`/admin/accounts/${id}/password`, { password }),
  deleteAdminAccount: (id: number) => http.delete<null>(`/admin/accounts/${id}`),

  listStreetLights: ({ signal, reportedOnly, ...params }: StreetLightsListParams = {}) =>
    http.get<PaginatedStreetLights>(
      `/admin/street-lights${buildQuery({ ...params, reportedOnly: reportedOnly ? 'true' : undefined })}`,
      { signal },
    ),
  getStreetLight: (id: number) => http.get<AdminStreetLightRow>(`/admin/street-lights/${id}`),
  createStreetLight: (lamp: LampFields) => http.post<AdminStreetLightRow>('/admin/street-lights', lampBody(lamp)),
  updateStreetLight: (id: number, lamp: LampChange) =>
    http.put<AdminStreetLightRow>(`/admin/street-lights/${id}`, lampBody(lamp)),
  deleteStreetLight: (id: number) => http.delete<{ message: string }>(`/admin/street-lights/${id}`),
  exportStreetLights: (format: ExportFormat, { search }: Pick<StreetLightsListParams, 'search'> = {}) =>
    downloadExport(`/admin/street-lights/export${buildQuery({ format, search })}`, format),

  importPreview: (file: File, columns?: ImportColumnMapping) => {
    const form = new FormData();
    form.append('file', file);
    const choice = columns && `${columns.number},${columns.latitude},${columns.longitude}`;
    return http.upload<ImportPreview>(`/admin/street-lights/import/preview${buildQuery({ columns: choice })}`, form);
  },
  getImportPreviewRows: (previewId: string, page: number, limit: number, sortBy: string, sortOrder: 'asc' | 'desc') =>
    http.get<ImportPreview>(
      `/admin/street-lights/import/preview/${encodeURIComponent(previewId)}${buildQuery({ page, limit, sortBy, sortOrder })}`,
    ),
  importConfirm: (previewId: string, allowUpdate: boolean) =>
    http.post<ImportConfirmResult>('/admin/street-lights/import/confirm', { previewId, allowUpdate }),
  getImportStatus: (id: number) => http.get<ImportBatchLog>(`/admin/street-lights/imports/${id}`),
  getImportRows: (id: number, params: PageParams & { outcome?: string; cursor?: number } = {}) =>
    http.get<ImportBatchRowPage>(`/admin/street-lights/imports/${id}/rows${buildQuery({ ...params })}`),

  getContactVerificationSettings: () => http.get<ContactVerificationSettings>('/admin/settings/contact-verification'),
  setEmailVerificationSetting: (enabled: boolean) =>
    http.put<EmailVerificationSetting>('/admin/settings/email-verification', { enabled }),
  setPhoneVerificationSetting: (enabled: boolean) =>
    http.put<PhoneVerificationSetting>('/admin/settings/phone-verification', { enabled }),
  getAusemioForwardingSetting: () => http.get<AusemioForwardingSetting>('/admin/settings/ausemio-forwarding'),

  getActivityLogs: (params: PageParams = {}) =>
    http.get<PaginatedAdminActivityLogs>(`/admin/logs/activity${buildQuery({ ...params })}`),
  getInventoryAuditLogs: (params: PageParams = {}) =>
    http.get<PaginatedInventoryAuditLogs>(`/admin/logs/inventory${buildQuery({ ...params })}`),
  getImportBatches: (params: PageParams = {}) =>
    http.get<ImportBatchHistoryPage>(`/admin/logs/imports${buildQuery({ ...params })}`),
  getIntegrationLogs: () => http.get<IntegrationLog[]>('/admin/logs/integration'),

  getDashboardOverview: () => http.get<AdminDashboardOverview>('/admin/reports/overview'),
  getFaultReportHistory: (params: PageParams = {}) =>
    http.get<FaultReportHistoryPage>(`/admin/reports/history${buildQuery({ ...params })}`),
};
