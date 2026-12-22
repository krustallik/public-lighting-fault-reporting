import { adminPath } from '@admin/config/adminRoutes';
import {
  connectionErrorMessage,
  refusedRequestMessage,
  SESSION_EXPIRED,
  UNREADABLE_ANSWER,
} from '@admin/services/requestErrors';
import type { ApiResponse } from '@admin/types/apiResponse';
import { API_BASE } from '@shared/apiBase';

/** A refused request, with the machine code and details some endpoints add. */
export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AdminApiError';
  }
}

export function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

/** `fetch` rejects with an English browser text when there is no answer; an abort is passed on as it is. */
async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, credentials: 'include' });
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw new AdminApiError(connectionErrorMessage(), 0);
  }
}

let renewal: Promise<boolean> | null = null;

/** Renews the session once for all requests that found it expired at the same time. */
function renewSession(): Promise<boolean> {
  if (!renewal) {
    const renew = () => fetch(`${API_BASE}/admin/auth/refresh`, { method: 'POST', credentials: 'include' });
    // A renewal replaces the token shared by all tabs. In turns, each tab sends the newest one.
    renewal = (navigator.locks ? navigator.locks.request('admin-session-renewal', renew) : renew())
      .then(
        (response) => response.ok,
        () => false,
      )
      .finally(() => {
        renewal = null;
      });
  }
  return renewal;
}

interface SessionOptions {
  /** The caller deals with a missing session itself; the page is not sent to the login. */
  silent?: boolean;
}

/** Sends a request; when the session has expired, renews it and tries once more. */
export async function sendWithSession(
  path: string,
  init: RequestInit = {},
  { silent = false }: SessionOptions = {},
): Promise<Response> {
  const response = await send(path, init);
  if (response.status !== 401) return response;
  const repeated = (await renewSession()) ? await send(path, init) : response;
  if (repeated.status !== 401) return repeated;
  if (!silent) window.location.assign(adminPath('login'));
  throw new AdminApiError(SESSION_EXPIRED, 401);
}

export async function readAnswer<T>(response: Response): Promise<T> {
  let body: ApiResponse<T> & { message?: string; code?: string; details?: unknown };
  try {
    body = await response.json();
  } catch {
    // A proxy in front of the API answers in HTML.
    throw new AdminApiError(response.ok ? UNREADABLE_ANSWER : refusedRequestMessage(response.status), response.status);
  }
  if (!response.ok) {
    throw new AdminApiError(
      refusedRequestMessage(response.status, body.message),
      response.status,
      body.code,
      body.details,
    );
  }
  return ('success' in body && body.success && 'data' in body ? body.data : body) as T;
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } };
}

export const http = {
  get: async <T>(path: string, options: SessionOptions & { signal?: AbortSignal } = {}): Promise<T> =>
    readAnswer<T>(await sendWithSession(path, { signal: options.signal }, options)),
  post: async <T>(path: string, body: unknown): Promise<T> =>
    readAnswer<T>(await sendWithSession(path, jsonRequest('POST', body))),
  put: async <T>(path: string, body: unknown): Promise<T> =>
    readAnswer<T>(await sendWithSession(path, jsonRequest('PUT', body))),
  delete: async <T>(path: string): Promise<T> => readAnswer<T>(await sendWithSession(path, { method: 'DELETE' })),
  upload: async <T>(path: string, form: FormData): Promise<T> =>
    readAnswer<T>(await sendWithSession(path, { method: 'POST', body: form })),
  /** A login has no session yet, so a 401 is an answer about the password. */
  login: async <T>(path: string, body: unknown): Promise<T> =>
    readAnswer<T>(await send(path, jsonRequest('POST', body))),
};
