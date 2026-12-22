import express from 'express';
import { createServer, request as nodeHttpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createRuntimeConfig } from '../../src/config/index.js';
import {
  createAdminCsrfGuard,
  createHostBoundary,
  hasValidAdminRequestProvenance,
} from '../../src/middleware/productionRequestBoundary.js';

const ADMIN_ORIGIN = 'https://admin.example.sk';
const PUBLIC_ORIGIN = 'https://mapa.example.sk';
const ADMIN_HOST = new URL(ADMIN_ORIGIN).host;
const PUBLIC_HOST = new URL(PUBLIC_ORIGIN).host;

describe('production admin request provenance', () => {
  it('accepts exact admin Origin and an exact-origin Referer fallback', () => {
    expect(hasValidAdminRequestProvenance({ origin: ADMIN_ORIGIN, fetchSite: 'same-origin' }, ADMIN_ORIGIN)).toBe(true);
    expect(
      hasValidAdminRequestProvenance(
        {
          referer: `${ADMIN_ORIGIN}/login`,
          fetchSite: 'same-origin',
        },
        ADMIN_ORIGIN,
      ),
    ).toBe(true);
  });

  it.each([
    ['public sibling origin', { origin: PUBLIC_ORIGIN, fetchSite: 'same-site' }],
    ['cross-site request', { origin: ADMIN_ORIGIN, fetchSite: 'cross-site' }],
    ['same-site without exact origin', { origin: PUBLIC_ORIGIN, fetchSite: 'same-origin' }],
    ['spoofed subdomain', { origin: `https://${ADMIN_HOST}.attacker.example` }],
    ['protocol-relative origin', { origin: `//${ADMIN_HOST}` }],
    ['missing provenance', {}],
    ['referer of the public site', { referer: `${PUBLIC_ORIGIN}/map` }],
    ['referer without HTTPS', { referer: `http://${ADMIN_HOST}/login` }],
    ['referer with credentials', { referer: `https://user:secret@${ADMIN_HOST}/login` }],
    ['referer that is not an address', { referer: 'admin' }],
  ])('rejects %s', (_case, provenance) => {
    expect(hasValidAdminRequestProvenance(provenance, ADMIN_ORIGIN)).toBe(false);
  });

  it('rejects invalid Origin even if a valid Referer is also supplied', () => {
    expect(
      hasValidAdminRequestProvenance(
        {
          origin: 'null',
          referer: `${ADMIN_ORIGIN}/login`,
        },
        ADMIN_ORIGIN,
      ),
    ).toBe(false);
  });
});

const productionEnv: Record<string, string> = {
  NODE_ENV: 'production',
  PUBLIC_ORIGIN,
  ADMIN_ORIGIN,
  TRUST_PROXY_CIDRS: '172.30.0.2/32',
  DB_HOST: 'db',
  DB_PORT: '5432',
  DB_NAME: 'synthetic_test',
  DB_USER: 'lighting_runtime',
  DB_PASSWORD: 'synthetic-runtime-password',
  JWT_SECRET: Buffer.from(Array.from({ length: 32 }, (_, index) => index + 1)).toString('base64url'),
};

describe('production admin host and CSRF middleware boundary', () => {
  let server: Server | undefined;
  let port = 0;

  async function start(): Promise<void> {
    const runtime = createRuntimeConfig(productionEnv);
    const app = express();
    app.use('/api/health', createHostBoundary(runtime, 'either'));
    app.get('/api/health', (_request, response) => response.sendStatus(204));
    app.use('/api/admin', createHostBoundary(runtime, 'admin'), createAdminCsrfGuard(runtime));
    app.post('/api/admin/action', (_request, response) => response.sendStatus(204));
    server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server?.once('error', reject);
      server?.listen(0, '127.0.0.1', resolve);
    });
    port = (server.address() as AddressInfo).port;
  }

  async function stop(): Promise<void> {
    if (!server?.listening) return;
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    server = undefined;
  }

  function post(headers: Record<string, string>): Promise<number> {
    return new Promise((resolve, reject) => {
      const request = nodeHttpRequest(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/admin/action',
          method: 'POST',
          headers,
        },
        (response) => {
          response.resume();
          response.once('end', () => resolve(response.statusCode ?? 0));
        },
      );
      request.once('error', reject);
      request.end();
    });
  }

  function getHealth(host?: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const request = nodeHttpRequest(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/health',
          method: 'GET',
          headers: host ? { host } : undefined,
        },
        (response) => {
          response.resume();
          response.once('end', () => resolve(response.statusCode ?? 0));
        },
      );
      request.once('error', reject);
      request.end();
    });
  }

  it('accepts the approved Host used by the loopback healthcheck and rejects the socket hostname', async () => {
    await start();
    try {
      expect(await getHealth()).toBe(403);
      expect(await getHealth(PUBLIC_HOST)).toBe(204);
      expect(await getHealth(ADMIN_HOST)).toBe(204);
    } finally {
      await stop();
    }
  });

  it('allows exact admin origin or exact admin referer fallback, including forged forwarded-host input', async () => {
    await start();
    try {
      expect(
        await post({
          host: ADMIN_HOST,
          origin: ADMIN_ORIGIN,
          'sec-fetch-site': 'same-origin',
          'x-forwarded-host': 'attacker.example',
        }),
      ).toBe(204);
      expect(
        await post({
          host: ADMIN_HOST,
          referer: `${ADMIN_ORIGIN}/login`,
          'sec-fetch-site': 'same-origin',
        }),
      ).toBe(204);
    } finally {
      await stop();
    }
  });

  it('rejects sibling public origin, missing provenance, and a public-host request', async () => {
    await start();
    try {
      expect(
        await post({
          host: ADMIN_HOST,
          origin: PUBLIC_ORIGIN,
          'sec-fetch-site': 'same-site',
        }),
      ).toBe(403);
      expect(await post({ host: ADMIN_HOST })).toBe(403);
      expect(
        await post({
          host: PUBLIC_HOST,
          origin: ADMIN_ORIGIN,
          'sec-fetch-site': 'same-origin',
        }),
      ).toBe(403);
    } finally {
      await stop();
    }
  });
});
