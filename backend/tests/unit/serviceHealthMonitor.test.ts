import { describe, expect, it, vi } from 'vitest';
import {
  checkMapTilesHealth,
  createServiceHealthMonitor,
  sampleTileUrl,
} from '../../src/services/serviceHealthMonitor.js';

describe('service health monitor', () => {
  it('builds a sample Košice tile URL from an XYZ template', () => {
    expect(sampleTileUrl('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png')).toEqual({
      url: 'https://a.tile.openstreetmap.org/13/4579/2825.png',
      provider: 'a.tile.openstreetmap.org',
    });
  });

  it('checks map tile availability with HEAD and falls back to GET on 405', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(new Response(null, { status: 206 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new TypeError('network down'));

    expect(await checkMapTilesHealth('https://tile.openstreetmap.org/{z}/{x}/{y}.png', fetchMock)).toEqual({
      works: true,
      provider: 'tile.openstreetmap.org',
      error: null,
    });
    expect(await checkMapTilesHealth('https://tile.openstreetmap.org/{z}/{x}/{y}.png', fetchMock)).toEqual({
      works: true,
      provider: 'tile.openstreetmap.org',
      error: null,
    });
    expect(await checkMapTilesHealth('https://tile.openstreetmap.org/{z}/{x}/{y}.png', fetchMock)).toEqual({
      works: false,
      provider: 'tile.openstreetmap.org',
      error: 'http',
    });
    expect(await checkMapTilesHealth('https://tile.openstreetmap.org/{z}/{x}/{y}.png', fetchMock)).toEqual({
      works: false,
      provider: 'tile.openstreetmap.org',
      error: 'connection',
    });
  });

  it('sends deduplicated alert e-mails on outage and re-arms after recovery', async () => {
    let clock = 1_000_000;
    let smsWorks = false;
    const sendAlertEmail = vi.fn<(to: string, subject: string, text: string) => Promise<void>>(async () => undefined);
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));

    const monitor = createServiceHealthMonitor({
      mapTileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      alertEmail: 'ops@example.test',
      checkSmsHealth: async () => ({
        works: smsWorks,
        balance: smsWorks ? 2.5 : 0,
        currency: 'EUR',
        from: 'Kosice',
        error: smsWorks ? null : 'credit',
      }),
      sendAlertEmail,
      fetchImpl: fetchMock,
      now: () => clock,
    });

    expect(monitor.alertEmailConfigured).toBe(true);
    await monitor.checkAll();
    expect(sendAlertEmail).toHaveBeenCalledTimes(1);
    expect(sendAlertEmail.mock.calls[0][0]).toBe('ops@example.test');
    expect(sendAlertEmail.mock.calls[0][1]).toContain('SMS brána');

    // Second check within 6h cooldown does not spam.
    clock += 60_000;
    await monitor.checkAll();
    expect(sendAlertEmail).toHaveBeenCalledTimes(1);

    // Recovery clears cooldown; a new outage notifies again immediately.
    smsWorks = true;
    clock += 60_000;
    await monitor.checkAll();
    expect(sendAlertEmail).toHaveBeenCalledTimes(1);

    smsWorks = false;
    clock += 60_000;
    await monitor.checkAll();
    expect(sendAlertEmail).toHaveBeenCalledTimes(2);
  });
});
