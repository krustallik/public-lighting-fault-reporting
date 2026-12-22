import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAdminSettingsRouter } from '../../src/routes/adminSettings.routes.js';
import { mountLocalTestSubmitRoutes, type ReportForwarding } from '../../src/routes/ausemioTest.routes.js';
import { createAusemioSubmitter, type IntegrationLogEntry } from '../../src/integrations/ausemio/ausemioSubmitter.js';
import { createAppSettingsService } from '../../src/services/appSettings.service.js';
import type { FaultHistoryStore } from '../../src/services/faultReportHistory.service.js';

vi.mock('../../src/db/pool.js', () => ({ pool: { query: vi.fn() } }));

let server: Server | undefined;
let baseUrl = '';

async function listen(app: express.Express): Promise<void> {
  server = createServer(app);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  await new Promise<void>((resolve) => server ? server.close(() => resolve()) : resolve());
  server = undefined;
});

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
    app.use((request, _response, next) => { request.admin = { id: 7, username: 'operator' } as never; next(); });
    app.use(createAdminSettingsRouter(settings, false, { allowed, target: 'https://city.invalid/public_issues', audit }));
    app.use(errorHandler);
    await listen(app);
    const put = (body: unknown) => fetch(`${baseUrl}/ausemio-forwarding`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { settings, audit, put };
  }

  it('needs the typed confirmation to switch on, and none to switch off', async () => {
    const { audit, put } = await startAdmin(true);
    expect(await (await fetch(`${baseUrl}/ausemio-forwarding`)).json()).toEqual({
      success: true, data: { enabled: false, allowed: true, target: 'https://city.invalid/public_issues' },
    });
    for (const body of [{ enabled: true }, { enabled: true, confirmation: 'ano' }, { enabled: 'true' }, { enabled: true, confirmation: 'ODOSLAT', extra: 1 }]) {
      expect((await put(body)).status).toBe(400);
    }
    expect(audit).not.toHaveBeenCalled();

    expect((await (await put({ enabled: true, confirmation: 'ODOSLAT' })).json() as { data: { enabled: boolean } }).data.enabled).toBe(true);
    expect((await (await put({ enabled: false })).json() as { data: { enabled: boolean } }).data.enabled).toBe(false);
    expect(audit.mock.calls.map((call) => (call as unknown[]).slice(0, 2))).toEqual([
      [7, 'ausemio_forwarding_enabled'], [7, 'ausemio_forwarding_disabled'],
    ]);
  });

  it('refuses to switch on a server without the permission', async () => {
    const { put } = await startAdmin(false);
    const response = await put({ enabled: true, confirmation: 'ODOSLAT' });
    expect(response.status).toBe(409);
    expect((await response.json() as { message: string }).message).toBe('Odosielanie do AUSEMIO nie je na tomto serveri povolené. Povoliť ho môže správca servera.');
  });
});

describe('submitting a report while forwarding', () => {
  const env = { NODE_ENV: 'production', REPORT_SUBMISSION_MODE: 'local-persistence' };

  function history() {
    const store = {
      recordSubmission: vi.fn<FaultHistoryStore['recordSubmission']>(async (_input, _authorize, deliver) => {
        const operatorPayload = { serviceCode: 2 as const, lamp: { lightPointId: 77, inventoryNumber: '20557', latitude: 48.74, longitude: 21.26 }, additionalInfo: '' };
        if (deliver && !await deliver(operatorPayload)) return { authorized: true, undelivered: true };
        return { authorized: true, id: '31', automaticNotes: [], operatorPayload };
      }),
      listHistory: vi.fn(async () => ({ items: [], total: 0 })),
    };
    return store satisfies FaultHistoryStore;
  }

  async function start(enabled: boolean, ok = true) {
    const store = history();
    const submit = vi.fn(async () => ({ ok, status: ok ? 201 : 422, dryRun: false }));
    const forwarding: ReportForwarding = { isEnabled: async () => enabled, submitter: { submit } };
    const app = express();
    mountLocalTestSubmitRoutes(app, env, undefined, store, undefined, undefined, forwarding);
    await listen(app);
    const send = (consent?: string) => {
      const form = new FormData();
      const fields = {
        'properties[vyber_sluzby]': '2', 'properties[tel_cislo]': '+421900000000', email: 'resident@example.test',
        locale: 'sk', lightPointId: '77', submissionAttemptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
        ...(consent ? { forwardingConsent: consent } : {}),
      };
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      return fetch(`${baseUrl}/api/reports/local-submit`, { method: 'POST', body: form });
    };
    return { store, submit, send };
  }

  it('sends nothing while the switch is off, whatever the form says', async () => {
    const { submit, send } = await start(false);
    expect(await (await send('true')).json()).toMatchObject({ success: true, forwarded: false });
    expect(submit).not.toHaveBeenCalled();
  });

  it('records nothing and sends nothing when the resident was not told about forwarding', async () => {
    const { store, submit, send } = await start(true);
    const response = await send();
    expect(response.status).toBe(409);
    expect((await response.json() as { error: { code: string } }).error.code).toBe('REPORT_FORWARDING_CONSENT_REQUIRED');
    expect(store.recordSubmission).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('forwards a consented report once', async () => {
    const { submit, send } = await start(true);
    expect(await (await send('true')).json()).toMatchObject({ success: true, forwarded: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('reports a refusal by the city as a failure', async () => {
    const { send } = await start(true, false);
    const response = await send('true');
    expect(response.status).toBe(502);
    expect((await response.json() as { error: { code: string } }).error.code).toBe('REPORT_FORWARDING_FAILED');
  });

  it('holds only a few database transactions open while the city is slow', async () => {
    const { submit, send } = await start(true);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    submit.mockImplementation(async () => { await gate; return { ok: true, status: 201, dryRun: false }; });
    const waiting = Array.from({ length: 4 }, () => send('true'));
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(4));
    expect((await send('true')).status).toBe(502);
    release();
    expect((await Promise.all(waiting)).map((response) => response.status)).toEqual([200, 200, 200, 200]);
    expect((await send('true')).status).toBe(200);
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
    const submit = vi.fn(async () => ({ ok: true, status: 201, dryRun: false }));
    const store: FaultHistoryStore = {
      recordSubmission: async (_input, _authorize, deliver) => {
        const operatorPayload = { serviceCode: 2 as const, lamp: { lightPointId: 77, inventoryNumber: '20557', latitude: 48.74, longitude: 21.26 }, additionalInfo: '' };
        await deliver?.(operatorPayload);
        return { authorized: true, id: '31', automaticNotes: [], operatorPayload };
      },
      listHistory: async () => ({ items: [], total: 0 }),
    };
    await listen(createApp(
      { NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'true', REPORT_SUBMISSION_MODE: 'local-persistence', ...permission },
      { appSettings: settings, ausemioLiveSubmitter: { submit }, faultHistoryStore: store },
    ));

    expect(await (await fetch(`${baseUrl}/api/reports/submission/status`)).json()).toEqual({ forwarding: sends });
    const form = new FormData();
    for (const [key, value] of Object.entries({
      'properties[vyber_sluzby]': '2', 'properties[tel_cislo]': '+421900000000', email: 'resident@example.test', locale: 'sk',
      lightPointId: '77', submissionAttemptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf', forwardingConsent: 'true',
    })) form.append(key, value);
    const response = await fetch(`${baseUrl}/api/dev/ausemio-test-submit`, { method: 'POST', body: form });
    expect(await response.json()).toMatchObject({ success: true, forwarded: sends });
    expect(submit).toHaveBeenCalledTimes(sends ? 1 : 0);
  });
});

describe('the request to AUSEMIO', () => {
  const config = { url: 'https://city.invalid/public_issues', liveConfirm: 'SEND_REAL_REPORTS' };

  async function sendWith(answers: Response[]) {
    const fetchImpl = vi.fn(async () => answers.shift()!);
    const entries: IntegrationLogEntry[] = [];
    const result = await createAusemioSubmitter('ausemio-live', config, fetchImpl as never, async (entry) => { entries.push(entry); })
      .submit([['email', 'resident@example.test']]);
    return { result, entries, calls: fetchImpl.mock.calls as unknown as Array<[string, RequestInit]> };
  }

  it('returns the XSRF cookie of the site the way its own page does', async () => {
    const page = new Response('', { status: 200, headers: [['set-cookie', 'XSRF-TOKEN=a%3Db; Path=/'], ['set-cookie', '_session=s1; HttpOnly']] });
    const { result, calls } = await sendWith([page, new Response('{}', { status: 201 })]);
    expect(result).toEqual({ ok: true, status: 201, dryRun: false });
    expect(calls[0][0]).toBe('https://city.invalid/');
    expect(calls[1][1].redirect).toBe('manual');
    expect(calls[1][1].headers).toEqual({ Accept: 'application/json', Cookie: 'XSRF-TOKEN=a%3Db; _session=s1', 'X-XSRF-TOKEN': 'a=b' });
  });

  it('sends without a token when the site gives none or cannot be asked', async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('', { status: 200 }));
    const result = await createAusemioSubmitter('ausemio-live', config, fetchImpl as never).submit([['email', 'r@x.test']]);
    expect(result.ok).toBe(true);
    expect(fetchImpl.mock.calls[1][1].headers).toEqual({ Accept: 'application/json' });
  });

  it('treats a redirect as not accepted', async () => {
    const { result } = await sendWith([new Response(''), new Response(null, { status: 302 })]);
    expect(result).toEqual({ ok: false, status: 302, dryRun: false });
  });

  it('logs which fields were refused, never their values', async () => {
    const refusal = new Response(JSON.stringify({ errors: { 'properties.ulica': ['resident@example.test is bad'], email: ['x'] } }),
      { status: 422, headers: { 'content-type': 'application/json' } });
    const { entries } = await sendWith([new Response(''), refusal]);
    expect(entries[0].responsePayload).toEqual({ status: 422, errorFields: ['properties.ulica', 'email'] });
    expect(JSON.stringify(entries[0].responsePayload)).not.toContain('resident@');
  });

  it.each([
    ['a list of errors', { errors: [{ field: 'email', message: 'resident@example.test' }, { message: 'x' }, null] }, { status: 422, errorFields: ['email'] }],
    ['no list of fields', { errors: 'resident@example.test is bad' }, { status: 422 }],
    ['an empty answer', null, { status: 422 }],
  ])('logs a refusal with %s without its texts', async (_case, body, logged) => {
    const { entries } = await sendWith([new Response(''), new Response(JSON.stringify(body), { status: 422 })]);
    expect(entries[0]).toMatchObject({ status: 'failed', errorMessage: 'HTTP 422' });
    expect(entries[0].responsePayload).toEqual(logged);
  });
});
