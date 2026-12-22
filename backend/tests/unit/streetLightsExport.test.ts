import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { queryMock, releaseMock, connectMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  releaseMock: vi.fn(),
  connectMock: vi.fn(),
}));
vi.mock('../../src/db/pool.js', () => ({ pool: { connect: connectMock } }));

import { streamStreetLightsExport } from '../../src/services/streetLightsExport.service.js';
import { parseImportSource } from '../support/streetLightsImport.js';

let server: ReturnType<typeof createServer> | undefined;
let baseUrl = '';
const row = { inventory_number: 'LP-2', longitude: 17.1, latitude: 48.1 };
const textIdRow = { inventory_number: 'SOL 001, Aténska', longitude: 21.262478, latitude: 48.758672 };

async function start(format: string): Promise<string> {
  server = createServer((_req, res) => {
    void streamStreetLightsExport(format as 'csv' | 'json' | 'geojson', {}, res).catch(() => {
      res.statusCode = 500;
      res.end('failed');
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function stop(): Promise<void> {
  if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
}

async function fetchExport(format: string): Promise<{ body: string; contentType: string }> {
  const response = await fetch(`${baseUrl}/${format}`);
  return { body: await response.text(), contentType: response.headers.get('content-type') ?? '' };
}

describe('streamed street-light export', () => {
  beforeEach(() => {
    queryMock.mockReset();
    releaseMock.mockReset();
    connectMock.mockReset();
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT inventory_number')) return { rows: [row, textIdRow] };
      return { rows: [] };
    });
    connectMock.mockResolvedValue({ query: queryMock, release: releaseMock });
  });
  afterEach(stop);

  it('streams CSV with exactly inventory_number,latitude,longitude and quotes a text id with a comma', async () => {
    baseUrl = await start('csv');
    const result = await fetchExport('csv');
    expect(result.contentType).toContain('text/csv');
    expect(result.body).toBe(
      'inventory_number,latitude,longitude\r\n' + 'LP-2,48.1,17.1\r\n' + '"SOL 001, Aténska",48.758672,21.262478\r\n',
    );
    expect(queryMock).toHaveBeenCalledWith(expect.stringContaining('REPEATABLE READ READ ONLY'));
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it('streams a versioned JSON object with only id and coordinates', async () => {
    baseUrl = await start('json');
    const result = await fetchExport('json');
    const decoded = JSON.parse(result.body) as { schemaVersion: number; items: Array<Record<string, unknown>> };
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.items[0]).toEqual({ inventory_number: 'LP-2', latitude: 48.1, longitude: 17.1 });
    expect(decoded.items[1].inventory_number).toBe('SOL 001, Aténska');
  });

  it('streams RFC 7946 GeoJSON with longitude-first coordinates and only the id as property', async () => {
    baseUrl = await start('geojson');
    const result = await fetchExport('geojson');
    const decoded = JSON.parse(result.body) as {
      type: string;
      features: Array<{ geometry: { coordinates: number[] }; properties: Record<string, unknown> }>;
    };
    expect(decoded.type).toBe('FeatureCollection');
    expect(decoded.features[0].geometry.coordinates).toEqual([17.1, 48.1]);
    expect(decoded.features[0].properties).toEqual({ inventory_number: 'LP-2' });
  });

  it('round-trips an exported CSV back through the import parser unchanged', async () => {
    baseUrl = await start('csv');
    const { body } = await fetchExport('csv');
    const rows = parseImportSource(Buffer.from(body), 'text/csv', 'export.csv');
    expect(rows.map((parsed) => parsed.payload)).toEqual([
      { inventory_number: 'LP-2', latitude: 48.1, longitude: 17.1 },
      { inventory_number: 'SOL 001, Aténska', latitude: 48.758672, longitude: 21.262478 },
    ]);
  });
});
