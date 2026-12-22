import type {
  ImportColumnMapping,
  PaginatedAdminActivityLogs,
  PaginatedInventoryAuditLogs,
  ImportBatchHistoryPage,
  AdminAccount,
  AdminUser,
  ImportConfirmResult,
  ImportPreview,
  ImportBatchRowPage,
  IntegrationLog,
  AusemioForwardingSetting,
  EmailVerificationSetting,
  PaginatedStreetLights,
  StreetLightsListParams,
  FaultReportHistoryPage,
  AdminDashboardOverview,
} from '@admin/types/admin';
import type { AdminStreetLightRow } from '@admin/types/admin';
import type { ApiResponse } from '@admin/types/apiResponse';
import { adminPath } from '@admin/config/adminRoutes';
import { connectionErrorMessage, refusedRequestMessage, SESSION_EXPIRED, UNREADABLE_ANSWER } from '@admin/services/requestErrors';
import { API_BASE } from '@shared/apiBase';

let refreshPromise: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    const renew = () => fetch(`${API_BASE}/admin/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    // A renewal replaces the token shared by all tabs. In turns, each tab sends the newest one.
    refreshPromise = (navigator.locks ? navigator.locks.request('admin-session-renewal', renew) : renew())
      .then((response) => {
        refreshPromise = null;
        return response.ok;
      })
      .catch(() => {
        refreshPromise = null;
        return false;
      });
  }
  return refreshPromise;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

/** `fetch` rejects with an English browser text when there is no answer; an abort is passed on as it is. */
async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw new AdminApiError(connectionErrorMessage(), 0);
  }
}

async function exportRequest(url: string, retried = false): Promise<Response> {
  const response = await send(url, { credentials: 'include' });
  if (response.status === 401 && !retried) {
    if (await tryRefresh()) return exportRequest(url, true);
    if (typeof window !== 'undefined') window.location.assign(adminPath('login'));
    throw new AdminApiError(SESSION_EXPIRED, 401);
  }
  if (!response.ok) {
    let message: string | undefined;
    try {
      const body = await response.json() as { message?: unknown };
      if (typeof body.message === 'string') message = body.message;
    } catch {
      // Not JSON: the status alone decides what to say.
    }
    throw new AdminApiError(refusedRequestMessage(response.status, message), response.status);
  }
  return response;
}

function exportFilename(response: Response, format: 'csv' | 'json' | 'geojson'): string {
  const fallback = `street-lights.${format}`;
  const disposition = response.headers.get('Content-Disposition');
  const filename = disposition?.match(/filename="([^"\\/]{1,255})"/i)?.[1];
  if (!filename || !filename.toLowerCase().endsWith(`.${format}`) || /[\u0000-\u001f]/.test(filename)) return fallback;
  return filename;
}

async function downloadExport(url: string, format: 'csv' | 'json' | 'geojson'): Promise<void> {
  const response = await exportRequest(url);
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = exportFilename(response, format);
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

/** A refused request, with the machine code and details some endpoints add. */
export class AdminApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly details?: unknown) {
    super(message);
    this.name = 'AdminApiError';
  }
}

async function parseJson<T>(response: Response): Promise<T> {
  let body: ApiResponse<T> & { message?: string; code?: string; details?: unknown };
  try {
    body = await response.json();
  } catch {
    // A proxy in front of the API answers in HTML.
    throw new AdminApiError(response.ok ? UNREADABLE_ANSWER : refusedRequestMessage(response.status), response.status);
  }
  if (!response.ok) {
    throw new AdminApiError(refusedRequestMessage(response.status, body.message), response.status, body.code, body.details);
  }
  if ('success' in body && body.success && 'data' in body) {
    return body.data as T;
  }
  return body as T;
}

async function adminRequest<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
  silent = false
): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const response = await send(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });

  const isAuthPath =
    path.includes('/admin/auth/login') || path.includes('/admin/auth/refresh');

  if (response.status === 401 && !retried && !isAuthPath) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      return adminRequest<T>(path, options, true, silent);
    }
    if (!silent && typeof window !== 'undefined') {
      window.location.assign(adminPath('login'));
    }
    throw new AdminApiError(SESSION_EXPIRED, 401);
  }

  return parseJson<T>(response);
}

export const adminApi = {
  login: (username: string, password: string) =>
    adminRequest<AdminUser>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () =>
    adminRequest<{ message: string }>('/admin/auth/logout', { method: 'POST' }),

  me: () => adminRequest<AdminUser | null>('/admin/auth/me', {}, false, true),

  createAdminAccount: (payload: { username: string; password: string; fullName?: string }) =>
    adminRequest<{ id: number; username: string }>('/admin/accounts', {
      method: 'POST', body: JSON.stringify(payload),
    }),

  listAdminAccounts: () => adminRequest<AdminAccount[]>('/admin/accounts'),

  changeAdminPassword: (id: number, password: string) =>
    adminRequest<null>(`/admin/accounts/${id}/password`, { method: 'PUT', body: JSON.stringify({ password }) }),

  deleteAdminAccount: (id: number) => adminRequest<null>(`/admin/accounts/${id}`, { method: 'DELETE' }),

  listStreetLights: (params: StreetLightsListParams = {}) =>
    adminRequest<PaginatedStreetLights>(
      `/admin/street-lights${buildQuery({
        page: params.page,
        limit: params.limit,
        search: params.search,
        sortBy: params.sortBy,
        sortOrder: params.sortOrder,
        period: params.period,
        reportedOnly: params.reportedOnly ? 'true' : undefined,
      })}`,
      { signal: params.signal }
    ),

  getStreetLight: (id: number) =>
    adminRequest<AdminStreetLightRow>(`/admin/street-lights/${id}`),

  createStreetLight: (payload: { inventoryNumber: string; latitude: number; longitude: number }) =>
    adminRequest<AdminStreetLightRow>('/admin/street-lights', {
      method: 'POST',
      body: JSON.stringify({
        inventory_number: payload.inventoryNumber,
        latitude: payload.latitude,
        longitude: payload.longitude,
      }),
    }),

  updateStreetLight: (
    id: number,
    payload: { inventoryNumber?: string; latitude?: number; longitude?: number }
  ) =>
    adminRequest<AdminStreetLightRow>(`/admin/street-lights/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        inventory_number: payload.inventoryNumber,
        latitude: payload.latitude,
        longitude: payload.longitude,
      }),
    }),

  deleteStreetLight: (id: number) =>
    adminRequest<{ message: string }>(`/admin/street-lights/${id}`, {
      method: 'DELETE',
    }),

  importPreview: (file: File, columns?: ImportColumnMapping) => {
    const formData = new FormData();
    formData.append('file', file);
    const choice = columns && `${columns.number},${columns.latitude},${columns.longitude}`;
    return adminRequest<ImportPreview>(`/admin/street-lights/import/preview${buildQuery({ columns: choice })}`, {
      method: 'POST',
      body: formData,
    });
  },

  getImportPreviewRows: (
    previewId: string,
    page: number,
    limit = 25,
    sortBy: 'rowIndex' | 'inventoryNumber' | 'action' | 'message' = 'rowIndex',
    sortOrder: 'asc' | 'desc' = 'asc'
  ) => adminRequest<ImportPreview>(`/admin/street-lights/import/preview/${encodeURIComponent(previewId)}${buildQuery({ page, limit, sortBy, sortOrder })}`),

  importConfirm: (previewId: string, allowUpdate: boolean) =>
    adminRequest<ImportConfirmResult>('/admin/street-lights/import/confirm', {
      method: 'POST',
      body: JSON.stringify({ previewId, allowUpdate }),
    }),

  getImportStatus: (id: number) =>
    adminRequest<ImportBatchHistoryPage['items'][number]>(`/admin/street-lights/imports/${id}`),

  getImportRows: (id: number, params: { outcome?: string; limit?: number; cursor?: number; page?: number } = {}) =>
    adminRequest<ImportBatchRowPage>(`/admin/street-lights/imports/${id}/rows${buildQuery(params)}`),

  exportStreetLights: async (
    format: 'csv' | 'json' | 'geojson',
    filters: Pick<StreetLightsListParams, 'search'> = {}
  ): Promise<void> => {
    const qs = buildQuery({ format, search: filters.search });
    await downloadExport(`${API_BASE}/admin/street-lights/export${qs}`, format);
  },

  getEmailVerificationSetting: () =>
    adminRequest<EmailVerificationSetting>('/admin/settings/email-verification'),

  setEmailVerificationSetting: (enabled: boolean) =>
    adminRequest<EmailVerificationSetting>('/admin/settings/email-verification', {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    }),

  getAusemioForwardingSetting: () =>
    adminRequest<AusemioForwardingSetting>('/admin/settings/ausemio-forwarding'),

  setAusemioForwardingSetting: (enabled: boolean, confirmation?: string) =>
    adminRequest<AusemioForwardingSetting>('/admin/settings/ausemio-forwarding', {
      method: 'PUT',
      body: JSON.stringify({ enabled, ...(confirmation === undefined ? {} : { confirmation }) }),
    }),

  getActivityLogs: (params: { page?: number; limit?: number } = {}) =>
    adminRequest<PaginatedAdminActivityLogs>(`/admin/logs/activity${buildQuery(params)}`),

  getInventoryAuditLogs: (params: { page?: number; limit?: number } = {}) =>
    adminRequest<PaginatedInventoryAuditLogs>(`/admin/logs/inventory${buildQuery(params)}`),

  getImportBatches: (params: { page?: number; limit?: number; offset?: number } = {}) =>
    adminRequest<ImportBatchHistoryPage>(`/admin/logs/imports${buildQuery(params)}`),

  getIntegrationLogs: () =>
    adminRequest<IntegrationLog[]>('/admin/logs/integration'),

  getFaultReportHistory: (params: { page?: number; limit?: number; offset?: number } = {}) =>
    adminRequest<FaultReportHistoryPage>(`/admin/reports/history${buildQuery(params)}`),

  getDashboardOverview: () => adminRequest<AdminDashboardOverview>('/admin/reports/overview'),
};
