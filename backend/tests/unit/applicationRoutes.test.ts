import { createServer, request as nodeHttpRequest, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

let server: Server | undefined;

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
};

async function startServer(env: Record<string, string | undefined> = { NODE_ENV: 'test' }): Promise<void> {
  server = createServer(createApp(env, { serviceAreaClassifier: () => 'inside' }));
  await new Promise<void>((resolve, reject) => {
    server?.once('error', reject);
    server?.listen(0, '127.0.0.1', resolve);
  });
}

async function stopServer(): Promise<void> {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
}

function postWithHost(path: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const address = server?.address() as AddressInfo;
    const request = nodeHttpRequest(
      {
        hostname: '127.0.0.1',
        port: address.port,
        path,
        method: 'POST',
        headers: { host },
      },
      (response: IncomingMessage) => {
        response.resume();
        response.once('end', () => resolve(response.statusCode ?? 0));
      },
    );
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

  it('never lets another origin read answers', async () => {
    await startServer({ NODE_ENV: 'test' });
    const { port } = server!.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}/api/none`, { headers: { origin: 'https://example.com' } });
    expect(answer.headers.get('access-control-allow-origin')).toBeNull();
    expect(answer.headers.get('x-powered-by')).toBeNull();
  });
});

describe('the report endpoint', () => {
  it('answers only on the address of the public site in production', async () => {
    await startServer(productionTestEnv);
    expect(await postWithHost('/api/reports', 'mapa.example.sk')).toBe(400);
    expect(await postWithHost('/api/reports', 'admin.example.sk')).toBe(403);
    expect(await postWithHost('/api/reports', 'another.example.sk')).toBe(403);
  });
});
