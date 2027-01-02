import type {
  EmailVerificationConfirmResponse,
  EmailVerificationRequestResponse,
  EmailVerificationStatus,
} from '@/types/emailVerification';
import type { ReportReceipt } from '@/types/reportSubmission';
import { API_BASE } from '@shared/apiBase';

/** A report the server did not accept. `status` is 0 when there was no usable answer at all. */
export class ReportSubmissionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ReportSubmissionError';
  }
}

export class EmailVerificationApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = 'EmailVerificationApiError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readReceipt(response: Response): Promise<ReportReceipt> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = isRecord(body) ? body.error : null;
    // A 404 of the endpoint names its reason (the lamp is gone); any other one means there is no endpoint.
    if (!isRecord(error) || typeof error.code !== 'string') {
      throw new ReportSubmissionError(
        0,
        response.status === 404 ? 'REPORT_CONNECTION_FAILED' : 'REPORT_RESPONSE_INVALID',
      );
    }
    throw new ReportSubmissionError(response.status, error.code);
  }

  if (
    !isRecord(body) ||
    body.success !== true ||
    typeof body.duplicate !== 'boolean' ||
    !Number.isSafeInteger(body.filesReceived) ||
    Number(body.filesReceived) < 0 ||
    typeof body.receiptId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.receiptId) ||
    (body.unconfirmed !== undefined && (body.unconfirmed !== true || !Number.isSafeInteger(body.retryAfterSeconds)))
  ) {
    throw new ReportSubmissionError(0, 'REPORT_RESPONSE_INVALID');
  }

  return body as unknown as ReportReceipt;
}

async function postVerification<T>(
  channel: 'email-verification' | 'phone-verification',
  path: string,
  payload: Record<string, string>,
): Promise<T> {
  const unavailable =
    channel === 'phone-verification' ? 'PHONE_VERIFICATION_UNAVAILABLE' : 'EMAIL_VERIFICATION_UNAVAILABLE';
  const response = await fetch(`${API_BASE}/reports/${channel}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'same-origin',
  });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new EmailVerificationApiError(response.status, unavailable);
  }
  if (!isRecord(body)) throw new EmailVerificationApiError(response.status, unavailable);
  if (!response.ok) {
    const error = body.error;
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : unavailable;
    const retryAfter = Number(response.headers.get('Retry-After'));
    throw new EmailVerificationApiError(
      response.status,
      code,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    );
  }
  if (body.success !== true) throw new EmailVerificationApiError(response.status, unavailable);
  return body as T;
}

export const api = {
  getEmailVerificationStatus: async (): Promise<EmailVerificationStatus> => {
    const response = await fetch(`${API_BASE}/reports/email-verification/status`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) throw new EmailVerificationApiError(response.status, 'EMAIL_VERIFICATION_STATUS_UNAVAILABLE');
    const body: unknown = await response.json();
    if (!isRecord(body) || typeof body.enabled !== 'boolean') {
      throw new EmailVerificationApiError(response.status, 'EMAIL_VERIFICATION_STATUS_UNAVAILABLE');
    }
    return { enabled: body.enabled };
  },

  getPhoneVerificationStatus: async (): Promise<EmailVerificationStatus> => {
    const response = await fetch(`${API_BASE}/reports/phone-verification/status`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) throw new EmailVerificationApiError(response.status, 'PHONE_VERIFICATION_STATUS_UNAVAILABLE');
    const body: unknown = await response.json();
    if (!isRecord(body) || typeof body.enabled !== 'boolean') {
      throw new EmailVerificationApiError(response.status, 'PHONE_VERIFICATION_STATUS_UNAVAILABLE');
    }
    return { enabled: body.enabled };
  },

  /** Whether reports currently go to the city system; the form words its notice and consent by it. */
  getSubmissionForwarding: async (): Promise<boolean> => {
    try {
      const response = await fetch(`${API_BASE}/reports/submission/status`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const body: unknown = response.ok ? await response.json() : null;
      return isRecord(body) && body.forwarding === true;
    } catch {
      // The server refuses to forward without the consent, so a wrong "no" cannot leak anything.
      return false;
    }
  },

  requestEmailVerificationCode: async (
    email: string,
    locale: 'sk' | 'en',
    intentId?: string,
  ): Promise<EmailVerificationRequestResponse> =>
    postVerification('email-verification', 'request', {
      email,
      locale,
      ...(intentId ? { intentId } : {}),
    }),

  verifyEmailCode: async (intentId: string, email: string, code: string): Promise<EmailVerificationConfirmResponse> =>
    postVerification('email-verification', 'verify', { intentId, email, code }),

  requestPhoneVerificationCode: async (
    phone: string,
    locale: 'sk' | 'en',
    intentId?: string,
  ): Promise<EmailVerificationRequestResponse> =>
    postVerification('phone-verification', 'request', {
      phone,
      locale,
      ...(intentId ? { intentId } : {}),
    }),

  verifyPhoneCode: async (intentId: string, phone: string, code: string): Promise<EmailVerificationConfirmResponse> =>
    postVerification('phone-verification', 'verify', { intentId, phone, code }),

  submitReport: async (formData: FormData): Promise<ReportReceipt> => {
    let response: Response;
    try {
      response = await fetch(`${API_BASE}/reports`, { method: 'POST', body: formData });
    } catch {
      throw new ReportSubmissionError(0, 'REPORT_CONNECTION_FAILED');
    }
    return readReceipt(response);
  },
};
