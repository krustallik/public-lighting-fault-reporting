import { createServer, request as nodeHttpRequest, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

let server: Server | undefined;
let baseUrl: string;

const productionTestEnv: Record<string, string> = {
  NODE_ENV: 'production',
  PUBLIC_ORIGIN: 'https://mapa.example.sk',
  ADMIN_ORIGIN: 'https://admin.example.sk',
  TRUST_PROXY_CIDRS: '172.30.0.2/32',
  JWT_SECRET: Buffer.from(Array.from({ length: 32 }, (_, index) => index + 1)).toString('base64url'),
  DB_HOST: 'db',
  DB_PORT: '5432',
  DB_NAME: 'lighting_production_test',
  DB_USER: 'lighting_runtime',
  DB_PASSWORD: 'synthetic-runtime-password',
  NOMINATIM_AUTO_GEOCODE: 'false',
  LOCAL_TEST_SUBMIT_ENABLED: 'false',
  REPORT_SUBMISSION_MODE: 'disabled',
};

async function startServer(env: Record<string, string | undefined> = {
  NODE_ENV: 'test',
  LOCAL_TEST_SUBMIT_ENABLED: 'true',
}): Promise<void> {
  server = createServer(createApp(env, { serviceAreaClassifier: () => 'inside' }));
  await new Promise<void>((resolve, reject) => {
    server?.once('error', reject);
    server?.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function stopServer(): Promise<void> {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => error ? reject(error) : resolve());
  });
}

function postWithHost(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const address = server?.address() as AddressInfo;
    const request = nodeHttpRequest({
      hostname: '127.0.0.1',
      port: address.port,
      path,
      method: 'POST',
      headers: { host: 'mapa.example.sk' },
    }, (response: IncomingMessage) => {
      response.resume();
      response.once('end', () => resolve(response.statusCode ?? 0));
    });
    request.once('error', reject);
    request.end();
  });
}

afterEach(stopServer);

describe('application settings by environment', () => {
  it('believes X-Forwarded-For only from the configured proxy', () => {
    const trusts = createApp(productionTestEnv).get('trust proxy') as (address: string, hop: number) => boolean;
    expect(trusts('172.30.0.2', 0)).toBe(true);
    expect(trusts('172.30.0.3', 0)).toBe(false);
    expect(createApp({ NODE_ENV: 'test' }).get('trust proxy')).toBe(false);
  });

  it('lets another origin read answers only outside production', async () => {
    const allowedOrigin = async (host?: string) => {
      const { port } = server!.address() as AddressInfo;
      return new Promise<string | undefined>((resolve, reject) => {
        nodeHttpRequest({ hostname: '127.0.0.1', port, path: '/api/none', headers: { origin: 'http://localhost:5173', ...(host ? { host } : {}) } }, (response) => {
          response.resume();
          resolve(response.headers['access-control-allow-origin']);
        }).once('error', reject).end();
      });
    };
    await startServer({ NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:5173' });
    expect(await allowedOrigin()).toBe('http://localhost:5173');
    await stopServer();
    await startServer(productionTestEnv);
    expect(await allowedOrigin('mapa.example.sk')).toBeUndefined();
  });
});

describe('current API report transport boundary', () => {
  it('does not expose the legacy public report submit route', async () => {
    await startServer();
    const response = await fetch(`${baseUrl}/api/reports/send`, { method: 'POST' });
    expect(response.status).toBe(404);
  });

  it('keeps the explicitly enabled local test route available', async () => {
    await startServer();
    const response = await fetch(`${baseUrl}/api/dev/ausemio-test-submit`, { method: 'POST' });
    expect(response.status).toBe(400);
    const body = await response.json() as { error?: { code?: string } };
    expect(body.error?.code).toBe('LOCAL_TEST_INVALID_PAYLOAD');
  });

  it.each([
    ['production with the local sink disabled', productionTestEnv],
    ['test without explicit opt-in', { NODE_ENV: 'test' }],
  ])('does not expose either report POST route in the full app when %s', async (reason, env) => {
    await startServer(env);

    const active = reason.startsWith('production')
      ? { status: await postWithHost('/api/dev/ausemio-test-submit') }
      : await fetch(`${baseUrl}/api/dev/ausemio-test-submit`, { method: 'POST' });
    const legacy = reason.startsWith('production')
      ? { status: await postWithHost('/api/reports/send') }
      : await fetch(`${baseUrl}/api/reports/send`, { method: 'POST' });

    expect(active.status).toBe(404);
    expect(legacy.status).toBe(404);
  });

  it('fails closed when production attempts to enable the local test sink', () => {
    expect(() => createApp({ ...productionTestEnv, LOCAL_TEST_SUBMIT_ENABLED: 'true' }))
      .toThrow(/LOCAL_TEST_SUBMIT_ENABLED/);
  });
});
