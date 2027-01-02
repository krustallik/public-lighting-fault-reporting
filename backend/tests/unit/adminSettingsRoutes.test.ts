import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createAdminSettingsRouter } from '../../src/routes/adminSettings.routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import type { AppSettingsService } from '../../src/services/appSettings.service.js';
import { AppError } from '../../src/utils/AppError.js';

let server: Server | undefined;
let baseUrl = '';

async function listen(app: express.Express): Promise<void> {
  server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server?.once('error', reject);
    server?.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
afterEach(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server?.close(() => resolve()));
  server = undefined;
});

function fakeSettings(initial: boolean): AppSettingsService & { enabled: boolean; phoneEnabled: boolean } {
  const state = { enabled: initial, phoneEnabled: false };
  return Object.assign(state, {
    getAusemioForwardingEnabled: vi.fn(async () => false),
    setAusemioForwardingEnabled: vi.fn(async () => undefined),
    getEmailVerificationEnabled: vi.fn(async () => state.enabled),
    setEmailVerificationEnabled: vi.fn(async (enabled: boolean, options: { mailConfigured: boolean }) => {
      if (enabled && !options.mailConfigured) throw new AppError(409, 'no key');
      state.enabled = enabled;
    }),
    getPhoneVerificationEnabled: vi.fn(async () => state.phoneEnabled),
    setPhoneVerificationEnabled: vi.fn(async (enabled: boolean, options: { smsConfigured: boolean }) => {
      if (enabled && !options.smsConfigured) throw new AppError(409, 'no sms key');
      state.phoneEnabled = enabled;
    }),
  });
}

async function mountRouter(settings: AppSettingsService, mailConfigured: boolean): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/settings', createAdminSettingsRouter(settings, mailConfigured));
  app.use(errorHandler);
  await listen(app);
}

const put = (body: unknown) =>
  fetch(`${baseUrl}/settings/email-verification`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('admin email-verification setting routes', () => {
  it('reports the live flag and whether a mail server is configured', async () => {
    await mountRouter(fakeSettings(true), true);
    const response = await fetch(`${baseUrl}/settings/email-verification`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { enabled: true, mailConfigured: true } });
  });

  it('toggles the flag and returns the new state', async () => {
    const settings = fakeSettings(false);
    await mountRouter(settings, true);
    const response = await put({ enabled: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { enabled: true, mailConfigured: true } });
    expect(settings.setEmailVerificationEnabled).toHaveBeenCalledWith(true, { mailConfigured: true });
    expect((await put({ enabled: false })).status).toBe(200);
    expect(settings.enabled).toBe(false);
  });

  it('refuses to enable without a mail server with 409 and leaves the flag off', async () => {
    const settings = fakeSettings(false);
    await mountRouter(settings, false);
    const response = await put({ enabled: true });
    expect(response.status).toBe(409);
    expect(settings.enabled).toBe(false);
    expect((await put({ enabled: false })).status).toBe(200);
  });

  it.each([undefined, null, [], {}, { enabled: 'true' }, { enabled: true, extra: 1 }])(
    'rejects an invalid body %j with 400 and does not call the service',
    async (body) => {
      const settings = fakeSettings(false);
      await mountRouter(settings, true);
      expect((await put(body)).status).toBe(400);
      expect(settings.setEmailVerificationEnabled).not.toHaveBeenCalled();
    },
  );

  it('is protected by the admin session when mounted in the real application', async () => {
    await listen(createApp({ NODE_ENV: 'test' }, { appSettings: fakeSettings(false) }));
    expect((await fetch(`${baseUrl}/api/admin/settings/email-verification`)).status).toBe(401);
    expect((await put(undefined)).status).toBeGreaterThanOrEqual(400);
  });
});
