import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import pg, { type Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate.js';
import { importGisplanLamps, type GisplanLamp } from '../../src/services/gisplanImport.js';

const enabled = process.env.P3_POSTGRES_INTEGRATION === 'true';
const baseConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'lighting_faults',
};
const createdDatabases = new Set<string>();
const maintenancePool = new pg.Pool(baseConfig);

async function createMigratedDatabase(): Promise<Pool> {
  const name = `gisplan_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await maintenancePool.query(`CREATE DATABASE "${name}"`);
  createdDatabases.add(name);
  const pool = new pg.Pool({ ...baseConfig, database: name });
  await pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
  await runMigrations(pool);
  return pool;
}

afterAll(async () => {
  for (const name of createdDatabases) {
    await maintenancePool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  }
  await maintenancePool.end();
});

const lamps: GisplanLamp[] = [
  { inventoryNumber: '20557', latitude: 48.7431758, longitude: 21.2678899 },
  { inventoryNumber: 'SOL 001, Aténska', latitude: 48.7586724, longitude: 21.2624784 },
];

describe.skipIf(!enabled)('GISPLAN import against PostGIS', () => {
  it('creates lamps, is idempotent, and keeps a text id with comma and spaces intact', async () => {
    const pool = await createMigratedDatabase();
    const client = await pool.connect();
    try {
      expect(await importGisplanLamps(client, lamps, { apply: true, replace: false }))
        .toEqual({ created: 2, unchanged: 0, updated: 0, removed: 0 });
      expect(await importGisplanLamps(client, lamps, { apply: true, replace: false }))
        .toEqual({ created: 0, unchanged: 2, updated: 0, removed: 0 });
      const { rows } = await pool.query<{ inventory_number: string; latitude: number; longitude: number }>(
        'SELECT inventory_number, ST_Y(geom) AS latitude, ST_X(geom) AS longitude FROM light_points ORDER BY inventory_number'
      );
      expect(rows.map((row) => row.inventory_number)).toEqual(['20557', 'SOL 001, Aténska']);
      expect(rows[0].latitude).toBeCloseTo(48.7431758, 7);
      const audits = await pool.query("SELECT COUNT(*)::int AS count FROM inventory_audit_events WHERE action = 'create'");
      expect(audits.rows[0].count).toBe(2);
    } finally {
      client.release();
      await pool.end();
    }
  });

  it('moves only the lamp whose position changed in the source', async () => {
    const pool = await createMigratedDatabase();
    const client = await pool.connect();
    try {
      await importGisplanLamps(client, lamps, { apply: true, replace: false });
      const moved = [{ ...lamps[0], latitude: lamps[0].latitude + 0.01 }, lamps[1]];
      expect(await importGisplanLamps(client, moved, { apply: true, replace: false }))
        .toEqual({ created: 0, unchanged: 1, updated: 1, removed: 0 });
      expect(await importGisplanLamps(client, moved, { apply: false, replace: false }))
        .toEqual({ created: 0, unchanged: 2, updated: 0, removed: 0 });
      const { rows } = await pool.query("SELECT inventory_number_snapshot AS lamp FROM inventory_audit_events WHERE action = 'update'");
      expect(rows).toEqual([{ lamp: lamps[0].inventoryNumber }]);
    } finally {
      client.release();
      await pool.end();
    }
  });

  it('dry run leaves the table untouched; replace needs a backup and removes lamps not in the input', async () => {
    const pool = await createMigratedDatabase();
    const client = await pool.connect();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gisplan-int-'));
    try {
      await pool.query("INSERT INTO light_points(inventory_number, geom) VALUES ('OLD-1', ST_SetSRID(ST_MakePoint(21, 48), 4326))");
      expect(await importGisplanLamps(client, lamps, { apply: false, replace: true }))
        .toEqual({ created: 2, unchanged: 0, updated: 0, removed: 1 });
      expect((await pool.query('SELECT COUNT(*)::int AS count FROM light_points')).rows[0].count).toBe(1);

      await expect(importGisplanLamps(client, lamps, { apply: true, replace: true })).rejects.toThrow(/backup/i);
      const backupPath = path.join(dir, 'legacy-lights-2026-12-21.json');
      fs.writeFileSync(backupPath, '{}');
      await importGisplanLamps(client, lamps, { apply: true, replace: true, backupPath });
      const { rows } = await pool.query('SELECT inventory_number FROM light_points ORDER BY inventory_number');
      expect(rows.map((row) => row.inventory_number)).toEqual(['20557', 'SOL 001, Aténska']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      client.release();
      await pool.end();
    }
  });
});
