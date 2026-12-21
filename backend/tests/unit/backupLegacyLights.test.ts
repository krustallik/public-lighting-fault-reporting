import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exportLegacyLights } from '../../src/scripts/backupLegacyLights.js';

const legacyRows = [
  {
    id: 1,
    inventory_number: '20557',
    external_id: 'ext-1',
    latitude: '48.7431758',
    longitude: '21.2678899',
    address: 'Ťahanovce 1',
    address_geocoded_at: null,
    district: 'Ťahanovce',
    lamp_type: 'stĺp cestný 10m',
    status: 'active',
    created_at: '2026-10-01T10:00:00.000Z',
    updated_at: '2026-10-02T10:00:00.000Z',
  },
  {
    id: 2,
    inventory_number: 'SOL 001, Aténska',
    external_id: null,
    latitude: '48.7586724',
    longitude: '21.2624784',
    address: null,
    address_geocoded_at: null,
    district: null,
    lamp_type: null,
    status: 'inactive',
    created_at: '2026-10-01T10:00:00.000Z',
    updated_at: '2026-10-01T10:00:00.000Z',
  },
];

function fakeClient(rows: unknown[]) {
  return { query: async () => ({ rows }) } as never;
}

describe('exportLegacyLights', () => {
  let outDir: string;

  beforeEach(() => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-lights-'));
  });
  afterEach(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
  });

  it('writes every legacy row with all old columns into a dated JSON file and returns the count', async () => {
    const result = await exportLegacyLights(fakeClient(legacyRows), outDir, new Date('2026-12-21T09:30:00.000Z'));

    expect(result.count).toBe(2);
    expect(path.basename(result.path)).toBe('legacy-lights-2026-12-21.json');
    const saved = JSON.parse(fs.readFileSync(result.path, 'utf8'));
    expect(saved.count).toBe(2);
    expect(saved.lights).toEqual(legacyRows);
    expect(saved.lights[1].inventory_number).toBe('SOL 001, Aténska');
    expect(saved.lights[0]).toHaveProperty('lamp_type', 'stĺp cestný 10m');
    expect(saved.lights[1]).toHaveProperty('status', 'inactive');
  });

  it('creates the output folder when it does not exist yet', async () => {
    const nested = path.join(outDir, 'backups', 'nested');
    const result = await exportLegacyLights(fakeClient(legacyRows), nested, new Date('2026-12-21T00:00:00.000Z'));
    expect(fs.existsSync(result.path)).toBe(true);
  });

  it('refuses to overwrite an existing backup of the same day', async () => {
    const today = new Date('2026-12-21T12:00:00.000Z');
    await exportLegacyLights(fakeClient(legacyRows), outDir, today);
    await expect(exportLegacyLights(fakeClient([]), outDir, today)).rejects.toThrow(/already exists/);
    const saved = JSON.parse(fs.readFileSync(path.join(outDir, 'legacy-lights-2026-12-21.json'), 'utf8'));
    expect(saved.count).toBe(2);
  });
});
