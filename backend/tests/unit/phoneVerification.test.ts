import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkSevenSmsHealth,
  SevenSmsVerificationProvider,
  smsVerificationText,
} from '../../src/services/emailVerification/smsVerificationProvider.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SMS verification provider', () => {
  it('keeps SMS verification text pure ASCII/GSM-7 within one segment', () => {
    for (const locale of ['sk', 'en'] as const) {
      const text = smsVerificationText('482913', locale);
      expect(text).toContain('482913');
      expect(text.length).toBeLessThanOrEqual(160);
      expect(/^[\x20-\x7E]+$/.test(text)).toBe(true);
    }
  });

  it('sends SMS via seven.io and rejects non-100 responses', async () => {
    const provider = new SevenSmsVerificationProvider({
      apiKey: 'test-key',
      from: 'Kosice',
      apiUrl: 'https://gateway.seven.io/api/sms',
    });
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: '100' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: '900' }), { status: 200 }));

    await expect(
      provider.sendVerificationCode({ phone: '+421905123456', code: '123456', locale: 'sk' }),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://gateway.seven.io/api/sms',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Api-Key': 'test-key' }),
      }),
    );

    await expect(
      provider.sendVerificationCode({ phone: '+421905123456', code: '123456', locale: 'sk' }),
    ).rejects.toThrow('SMS verification delivery failed.');
  });

  it('checks seven.io health via free /balance HTTP endpoint', async () => {
    const cfg = { apiKey: 'test-key', from: 'Kosice', apiUrl: 'https://gateway.seven.io/api/sms' };
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ amount: 0.5, currency: 'EUR' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ amount: 0, currency: 'EUR' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify('900'), { status: 200 }))
      .mockRejectedValueOnce(new TypeError('network down'));

    expect(await checkSevenSmsHealth(cfg)).toEqual({
      works: true,
      balance: 0.5,
      currency: 'EUR',
      from: 'Kosice',
      error: null,
    });
    expect(await checkSevenSmsHealth(cfg)).toEqual({
      works: false,
      balance: 0,
      currency: 'EUR',
      from: 'Kosice',
      error: 'credit',
    });
    expect(await checkSevenSmsHealth(cfg)).toEqual({
      works: false,
      balance: null,
      currency: 'EUR',
      from: 'Kosice',
      error: 'auth',
    });
    expect(await checkSevenSmsHealth(cfg)).toEqual({
      works: false,
      balance: null,
      currency: 'EUR',
      from: 'Kosice',
      error: 'connection',
    });
  });
});
