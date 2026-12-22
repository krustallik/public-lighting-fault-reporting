import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, EmailVerificationApiError } from '@/services/api';

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

afterEach(() => vi.unstubAllGlobals());

describe('public API client contracts', () => {
  it('reads whether e-mail verification is on', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ enabled: false }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.getEmailVerificationStatus()).resolves.toEqual({ enabled: false });
    expect(fetchMock.mock.calls[0]).toEqual([
      '/api/reports/email-verification/status',
      {
        credentials: 'same-origin',
        cache: 'no-store',
      },
    ]);
  });

  it('sends OTP request and verify payloads as same-origin JSON with optional intent reuse', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          intentId: '12345678-1234-4234-8234-123456789abc',
          expiresInSeconds: 600,
          retryAfterSeconds: 60,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: true, verificationToken: 'synthetic-token', expiresInSeconds: 590 }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: true, intentId: 'new-intent', expiresInSeconds: 600, retryAfterSeconds: 60 }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await api.requestEmailVerificationCode('citizen@example.test', 'sk');
    await api.verifyEmailCode('12345678-1234-4234-8234-123456789abc', 'citizen@example.test', '135790');
    await api.requestEmailVerificationCode('citizen@example.test', 'en', '12345678-1234-4234-8234-123456789abc');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/reports/email-verification/request',
      '/api/reports/email-verification/verify',
      '/api/reports/email-verification/request',
    ]);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      email: 'citizen@example.test',
      locale: 'sk',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      intentId: '12345678-1234-4234-8234-123456789abc',
      email: 'citizen@example.test',
      code: '135790',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({
      email: 'citizen@example.test',
      locale: 'en',
      intentId: '12345678-1234-4234-8234-123456789abc',
    });
  });

  it('maps status, rate-limit, malformed JSON, and unreadable payload failures to closed API errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ enabled: 'yes' }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, error: { code: 'EMAIL_VERIFICATION_RESEND_COOLDOWN' } }, 429, {
          'Retry-After': '45',
        }),
      )
      .mockResolvedValueOnce(new Response('{bad-json', { status: 503 }))
      .mockResolvedValueOnce(jsonResponse(['unexpected'], 200));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.getEmailVerificationStatus()).rejects.toMatchObject({
      name: 'EmailVerificationApiError',
      status: 200,
      code: 'EMAIL_VERIFICATION_STATUS_UNAVAILABLE',
    });
    await expect(api.requestEmailVerificationCode('citizen@example.test', 'en')).rejects.toMatchObject({
      status: 429,
      code: 'EMAIL_VERIFICATION_RESEND_COOLDOWN',
      retryAfterSeconds: 45,
    });
    await expect(api.verifyEmailCode('intent', 'citizen@example.test', 'wrong')).rejects.toMatchObject({
      status: 503,
      code: 'EMAIL_VERIFICATION_UNAVAILABLE',
    });
    await expect(api.getEmailVerificationStatus()).rejects.toBeInstanceOf(EmailVerificationApiError);
  });
});
