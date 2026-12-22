import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAdminSettingsRouter } from '../../src/routes/adminSettings.routes.js';
import { createAppSettingsService } from '../../src/services/appSettings.service.js';
import type { FaultHistoryStore } from '../../src/services/faultHistory/types.js';
import { listen, stopListening } from '../support/httpServer.js';
import { reportForm } from '../support/reportForm.js';

vi.mock('../../src/db/pool.js', () => ({ pool: { query: vi.fn() } }));

let baseUrl = '';

afterEach(stopListening);

/** A real settings service over an in-memory app_settings table. */
function memorySettings() {
  const stored = new Map<string, unknown>();
  const query = vi.fn(async (text: string, values: unknown[]) => {
    if (text.startsWith('INSERT')) stored.set(String(values[0]), JSON.parse(String(values[1])));
    return { rows: stored.has(String(values[0])) ? [{ value: stored.get(String(values[0])) }] : [] };
  });
  return createAppSettingsService({ query: query as never, defaultEmailVerificationEnabled: false });
}

describe('the forwarding setting', () => {
  it('is off until it is switched on, and cannot be switched on where sending is not allowed', async () => {
    const settings = memorySettings();
    expect(await settings.getAusemioForwardingEnabled()).toBe(false);
    await expect(settings.setAusemioForwardingEnabled(true, { allowed: false })).rejects.toMatchObject({ status: 409 });
    await settings.setAusemioForwardingEnabled(true, { allowed: true });
    expect(await settings.getAusemioForwardingEnabled()).toBe(true);
    await settings.setAusemioForwardingEnabled(false, { allowed: false });
    expect(await settings.getAusemioForwardingEnabled()).toBe(false);
  });

  async function startAdmin(allowed: boolean) {
    const settings = memorySettings();
    const audit = vi.fn(async () => undefined);
    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => {
      request.admin = { id: 7, username: 'operator' } as never;
      next();
    });
    app.use(
      createAdminSettingsRouter(settings, false, { allowed, target: 'https://city.invalid/public_issues', audit }),
    );
    app.use(errorHandler);
    baseUrl = await listen(app);
    const put = (body: unknown) =>
      fetch(`${baseUrl}/ausemio-forwarding`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    return { settings, audit, put };
  }

  it('needs the typed confirmation to switch on, and none to switch off', async () => {
    const { audit, put } = await startAdmin(true);
    expect(await (await fetch(`${baseUrl}/ausemio-forwarding`)).json()).toEqual({
      success: true,
      data: { enabled: false, allowed: true, target: 'https://city.invalid/public_issues' },
    });
    for (const body of [
      { enabled: true },
      { enabled: true, confirmation: 'ano' },
      { enabled: 'true' },
      { enabled: true, confirmation: 'ODOSLAT', extra: 1 },
    ]) {
      expect((await put(body)).status).toBe(400);
    }
    expect(audit).not.toHaveBeenCalled();

    expect(
      ((await (await put({ enabled: true, confirmation: 'ODOSLAT' })).json()) as { data: { enabled: boolean } }).data
        .enabled,
    ).toBe(true);
    expect(((await (await put({ enabled: false })).json()) as { data: { enabled: boolean } }).data.enabled).toBe(false);
    expect(audit.mock.calls.map((call) => (call as unknown[]).slice(0, 2))).toEqual([
      [7, 'ausemio_forwarding_enabled'],
      [7, 'ausemio_forwarding_disabled'],
    ]);
  });

  it('refuses to switch on a server without the permission', async () => {
    const { put } = await startAdmin(false);
    const response = await put({ enabled: true, confirmation: 'ODOSLAT' });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { message: string }).message).toBe(
      'Odosielanie do AUSEMIO nie je na tomto serveri povolené. Povoliť ho môže správca servera.',
    );
  });
});

describe('the whole application with the switch in every position', () => {
  it.each([
    ['the server does not permit sending', {}, true, false],
    ['the permission is misspelled', { AUSEMIO_LIVE_CONFIRM: 'yes' }, true, false],
    ['the server permits it, the switch is off', { AUSEMIO_LIVE_CONFIRM: 'SEND_REAL_REPORTS' }, false, false],
    ['the server permits it and the switch is on', { AUSEMIO_LIVE_CONFIRM: 'SEND_REAL_REPORTS' }, true, true],
  ])('%s', async (_case, permission, switchedOn, sends) => {
    const settings = memorySettings();
    await settings.setAusemioForwardingEnabled(switchedOn, { allowed: true });
    const submit = vi.fn(async () => 'accepted' as const);
    const store: FaultHistoryStore = {
      recordSubmission: async (_input, _authorize, deliver) => {
        const operatorPayload = {
          serviceCode: 2 as const,
          lamp: { lightPointId: 77, inventoryNumber: '20557', latitude: 48.74, longitude: 21.26 },
          additionalInfo: '',
        };
        const sent = (await deliver?.(operatorPayload)) === 'accepted';
        return {
          authorized: true,
          id: '31',
          automaticNotes: [],
          operatorPayload,
          ...(sent ? { delivery: 'sent' as const } : {}),
        };
      },
      listHistory: async () => ({ items: [], total: 0 }),
    };
    baseUrl = await listen(
      createApp(
        { NODE_ENV: 'test', ...permission },
        { appSettings: settings, ausemioSubmitter: submit, faultHistoryStore: store },
      ),
    );

    expect(await (await fetch(`${baseUrl}/api/reports/submission/status`)).json()).toEqual({ forwarding: sends });
    const response = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      body: reportForm({ forwardingConsent: 'true' }),
    });
    expect(await response.json()).toMatchObject({ success: true, forwarded: sends });
    expect(submit).toHaveBeenCalledTimes(sends ? 1 : 0);
  });
});
