import { describe, expect, it, vi } from 'vitest';
import { createAppSettingsService } from '../../src/services/appSettings.service.js';
import { AppError } from '../../src/utils/AppError.js';

function setup(options: { stored?: unknown; defaultEnabled?: boolean } = {}) {
  let clock = 1_000_000;
  const rows = new Map<string, unknown>();
  if (options.stored !== undefined) rows.set('email_verification_enabled', options.stored);
  const query = vi.fn(async (text: string, params: unknown[] = []) => {
    if (/^\s*SELECT/i.test(text)) {
      const key = params[0] as string;
      return { rows: rows.has(key) ? [{ value: rows.get(key) }] : [] };
    }
    rows.set(params[0] as string, JSON.parse(params[1] as string));
    return { rows: [] };
  });
  const service = createAppSettingsService({
    query: query as never,
    defaultEmailVerificationEnabled: options.defaultEnabled ?? false,
    now: () => clock,
  });
  return {
    service,
    query,
    advance: (ms: number) => {
      clock += ms;
    },
    rows,
  };
}

describe('app settings: email verification switch', () => {
  it('falls back to the configured default when nothing is stored', async () => {
    expect(await setup({ defaultEnabled: false }).service.getEmailVerificationEnabled()).toBe(false);
    expect(await setup({ defaultEnabled: true }).service.getEmailVerificationEnabled()).toBe(true);
  });

  it('prefers the stored value over the default and ignores malformed stored values', async () => {
    expect(await setup({ stored: true, defaultEnabled: false }).service.getEmailVerificationEnabled()).toBe(true);
    expect(await setup({ stored: false, defaultEnabled: true }).service.getEmailVerificationEnabled()).toBe(false);
    expect(await setup({ stored: 'yes', defaultEnabled: false }).service.getEmailVerificationEnabled()).toBe(false);
  });

  it('caches reads for 30 seconds and re-reads afterwards, so a flip applies without a restart', async () => {
    const { service, query, advance, rows } = setup({ stored: false });
    await service.getEmailVerificationEnabled();
    await service.getEmailVerificationEnabled();
    expect(query).toHaveBeenCalledTimes(1);

    rows.set('email_verification_enabled', true); // changed by another instance
    advance(29_000);
    expect(await service.getEmailVerificationEnabled()).toBe(false);
    advance(2_000);
    expect(await service.getEmailVerificationEnabled()).toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('refuses to enable verification without a mail server and writes nothing', async () => {
    const { service, query } = setup({ stored: false });
    const failure = await service.setEmailVerificationEnabled(true, { mailConfigured: false }).catch((error) => error);
    expect(failure).toBeInstanceOf(AppError);
    expect(failure.statusCode ?? failure.status).toBe(409);
    expect(query.mock.calls.filter(([text]) => /INSERT/i.test(text))).toHaveLength(0);
    expect(await service.getEmailVerificationEnabled()).toBe(false);
  });

  it('enables with a key, takes effect immediately on this instance, and can always be switched off', async () => {
    const { service } = setup({ stored: false });
    expect(await service.getEmailVerificationEnabled()).toBe(false);
    await service.setEmailVerificationEnabled(true, { mailConfigured: true });
    expect(await service.getEmailVerificationEnabled()).toBe(true);
    // Switching off never needs a key, even if the key was removed meanwhile.
    await service.setEmailVerificationEnabled(false, { mailConfigured: false });
    expect(await service.getEmailVerificationEnabled()).toBe(false);
  });

  it('upserts a JSON boolean under a single key', async () => {
    const { service, query } = setup();
    await service.setEmailVerificationEnabled(true, { mailConfigured: true });
    const write = query.mock.calls.find(([text]) => /INSERT/i.test(text))!;
    expect(write[0]).toMatch(/ON CONFLICT \(key\) DO UPDATE/i);
    expect(write[1]).toEqual(['email_verification_enabled', 'true']);
  });
});
