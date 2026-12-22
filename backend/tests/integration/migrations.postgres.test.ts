import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import pg, { type Pool } from 'pg';
import { runMigrations } from '../../src/db/migrate.js';
import { canonicalizeInventoryNumber } from '../../src/domain/inventoryIdentity.js';
import { migrationChecksum } from '../../src/db/migrationChecksum.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

const baseConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'lighting_faults',
};
const createdDatabases = new Set<string>();
const maintenancePool = new pg.Pool(baseConfig);

function testDatabaseName(): string {
  return `migration_case_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

async function createDatabase(): Promise<{ name: string; pool: Pool }> {
  const name = testDatabaseName();
  await maintenancePool.query(`CREATE DATABASE "${name}"`);
  createdDatabases.add(name);
  return { name, pool: new pg.Pool({ ...baseConfig, database: name }) };
}

async function installTrigramExtension(pool: Pool): Promise<void> {
  await pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
}

async function createNonUtf8Database(): Promise<{ name: string; pool: Pool }> {
  const name = testDatabaseName();
  await maintenancePool.query(
    `CREATE DATABASE "${name}" WITH TEMPLATE template0 ENCODING 'LATIN1' LC_COLLATE 'C' LC_CTYPE 'C'`,
  );
  createdDatabases.add(name);
  return { name, pool: new pg.Pool({ ...baseConfig, database: name }) };
}

afterAll(async () => {
  for (const name of createdDatabases) {
    await maintenancePool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  }
  await maintenancePool.end();
});

describe.skipIf(!databaseTestsEnabled)('database migrations', () => {
  it('rejects non-UTF8 encoding before creating any application schema', async () => {
    const { pool } = await createNonUtf8Database();
    try {
      const { rows: encoding } = await pool.query<{ server_encoding: string }>(
        "SELECT current_setting('server_encoding') AS server_encoding",
      );
      expect(encoding[0].server_encoding).toBe('LATIN1');
      await expect(runMigrations(pool)).rejects.toThrow(/must use UTF8 encoding; found LATIN1/i);
      const { rows } = await pool.query<{ ledger: string | null; light_points: string | null; app_tables: string }>(
        `SELECT to_regclass('public.schema_migrations')::text AS ledger,
                to_regclass('public.light_points')::text AS light_points,
                (SELECT COUNT(*)::text FROM pg_tables WHERE schemaname='public') AS app_tables`,
      );
      expect(rows[0]).toEqual({ ledger: null, light_points: null, app_tables: '0' });
    } finally {
      await pool.end();
    }
  });

  it('migrates a fresh database, replays as a no-op, and enforces direct-SQL invariants', async () => {
    const { pool } = await createDatabase();
    try {
      await installTrigramExtension(pool);
      await runMigrations(pool);
      const firstLedger = await pool.query('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
      expect(firstLedger.rows.map((row) => row.version)).toEqual([
        '0001',
        '0002',
        '0003',
        '0004',
        '0005',
        '0006',
        '0007',
        '0008',
        '0009',
        '0010',
      ]);
      const sourceMigration = fs.readFileSync(
        path.resolve(process.cwd(), 'src/db/migrations/0001_initial_schema.sql'),
        'utf8',
      );
      expect(firstLedger.rows[0].checksum).toBe(migrationChecksum(sourceMigration));
      await runMigrations(pool);
      const replayLedger = await pool.query('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
      expect(replayLedger.rows).toEqual(firstLedger.rows);

      const { rows: indexRows } = await pool.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname='public'
          AND indexname IN ('light_points_geom_gist_idx', 'light_points_inventory_number_trgm_idx',
                            'light_points_external_id_trgm_idx', 'light_points_address_trgm_idx',
                            'light_points_district_trgm_idx', 'light_points_lamp_type_trgm_idx',
                            'idx_light_points_status')`,
      );
      // Migration 0008 drops the indexes that depended on the removed lamp columns.
      expect(indexRows.map((row) => row.indexname).sort()).toEqual([
        'light_points_geom_gist_idx',
        'light_points_inventory_number_trgm_idx',
      ]);
      const { rows: lampColumns } = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_name='light_points' ORDER BY column_name`,
      );
      expect(lampColumns.map((row) => row.column_name)).toEqual([
        'created_at',
        'geom',
        'id',
        'inventory_number',
        'updated_at',
      ]);
      const { rows: localityColumn } = await pool.query<{ is_nullable: string }>(
        `SELECT is_nullable FROM information_schema.columns
          WHERE table_name='fault_report_history' AND column_name='locality'`,
      );
      expect(localityColumn[0].is_nullable).toBe('YES');

      await pool.query(
        `INSERT INTO light_points(inventory_number, geom)
         VALUES ('Café', ST_SetSRID(ST_MakePoint(21, 48),4326)),
                ('00123', ST_SetSRID(ST_MakePoint(22, 49),4326)),
                ('123', ST_SetSRID(ST_MakePoint(23, 50),4326)),
                ('ABC', ST_SetSRID(ST_MakePoint(24, 51),4326)),
                ('abc', ST_SetSRID(ST_MakePoint(25, 52),4326))`,
      );
      await expect(
        pool.query(
          `INSERT INTO light_points(inventory_number, geom) VALUES (' Café ', ST_SetSRID(ST_MakePoint(21,48),4326))`,
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query(
          `INSERT INTO light_points(inventory_number, geom) VALUES ('ABC', ST_SetSRID(ST_MakePoint(21,48),4326))`,
        ),
      ).rejects.toMatchObject({ code: '23505' });
      const vector = edgeTrimVector();
      const { rows: parityRows } = await pool.query<{ canonical: string }>(
        `SELECT canonical_inventory_number($1) AS canonical`,
        [vector.input],
      );
      expect(parityRows[0].canonical).toBe(vector.expected);
      expect(vector.expected).toBe(canonicalizeInventoryNumber(vector.input));
      const nonMember = '\u0085P3-NEL\u0085';
      const { rows: nonMemberRows } = await pool.query<{ canonical: string }>(
        'SELECT canonical_inventory_number($1) AS canonical',
        [nonMember],
      );
      expect(nonMemberRows[0].canonical).toBe(nonMember);
      expect(canonicalizeInventoryNumber(nonMember)).toBe(nonMember);
      await pool.query(
        'INSERT INTO light_points(inventory_number, geom) VALUES ($1, ST_SetSRID(ST_MakePoint(20,48),4326))',
        [nonMember],
      );
      await expect(
        pool.query(
          `INSERT INTO light_points(inventory_number, geom) VALUES ('P3-BAD-LON', ST_SetSRID(ST_MakePoint(181,48),4326))`,
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query(
          `INSERT INTO light_points(inventory_number, geom) VALUES ('P3-EMPTY', ST_GeomFromText('POINT EMPTY',4326))`,
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query(
          `INSERT INTO light_points(inventory_number, geom) VALUES ('P3-BAD-SRID', ST_SetSRID(ST_MakePoint(20,48),3857))`,
        ),
      ).rejects.toMatchObject({ code: '22023' });
    } finally {
      await pool.end();
    }
  });

  it('fails closed at migration 0006 until the DBA preinstalls pg_trgm, then retries safely', async () => {
    const { pool } = await createDatabase();
    try {
      await expect(runMigrations(pool)).rejects.toThrow(/migration 0006_inventory_search_trgm\.sql failed/i);
      const beforeRetry = await pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version',
      );
      expect(beforeRetry.rows.map((row) => row.version)).toEqual(['0001', '0002', '0003', '0004', '0005']);
      const absentIndexes = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM pg_indexes WHERE schemaname='public'
          AND indexname LIKE 'light_points_%_trgm_idx'`,
      );
      expect(absentIndexes.rows[0].count).toBe('0');

      await installTrigramExtension(pool);
      await runMigrations(pool);
      const afterRetry = await pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version',
      );
      expect(afterRetry.rows.map((row) => row.version)).toEqual([
        '0001',
        '0002',
        '0003',
        '0004',
        '0005',
        '0006',
        '0007',
        '0008',
        '0009',
        '0010',
      ]);
      const indexes = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM pg_indexes WHERE schemaname='public'
          AND indexname LIKE 'light_points_%_trgm_idx'`,
      );
      expect(indexes.rows[0].count).toBe('1');
    } finally {
      await pool.end();
    }
  });

  it('refuses a database that has tables of another application', async () => {
    const { pool } = await createDatabase();
    try {
      await pool.query('CREATE TABLE somebody_elses (id integer)');
      await expect(runMigrations(pool)).rejects.toThrow(/tables of another application/i);
      const { rows } = await pool.query<{ ledger: string | null }>(
        "SELECT to_regclass('public.schema_migrations')::text AS ledger",
      );
      expect(rows[0].ledger).toBeNull();
    } finally {
      await pool.end();
    }
  });

  it('serializes concurrent migration runners and rejects applied checksum drift', async () => {
    const { name, pool } = await createDatabase();
    const second = new pg.Pool({ ...baseConfig, database: name });
    try {
      await installTrigramExtension(pool);
      await Promise.all([runMigrations(pool), runMigrations(second)]);
      const before = await pool.query('SELECT version FROM schema_migrations ORDER BY version');
      expect(before.rows.map((row) => row.version)).toEqual([
        '0001',
        '0002',
        '0003',
        '0004',
        '0005',
        '0006',
        '0007',
        '0008',
        '0009',
        '0010',
      ]);
      await pool.query("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE version='0001'");
      await expect(runMigrations(pool)).rejects.toThrow(/checksum\/name mismatch/i);
      const after = await pool.query('SELECT version FROM schema_migrations ORDER BY version');
      expect(after.rows).toEqual(before.rows);
    } finally {
      await second.end();
      await pool.end();
    }
  });

  it('rolls back a failed transactional migration and leaves startup state fail-closed', async () => {
    const { pool } = await createDatabase();
    try {
      const baseline = fs.readFileSync(
        path.resolve(process.cwd(), 'src/db/migrations/0001_initial_schema.sql'),
        'utf8',
      );
      await pool.query(baseline);
      await pool.query(`CREATE TABLE schema_migrations (
        version TEXT PRIMARY KEY, name TEXT NOT NULL, checksum CHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      const checksum = migrationChecksum(baseline);
      await pool.query('INSERT INTO schema_migrations(version, name, checksum) VALUES ($1, $2, $3)', [
        '0001',
        'initial_schema',
        checksum,
      ]);
      await pool.query('CREATE INDEX light_points_geom_gist_idx ON admins(id)');

      await expect(runMigrations(pool)).rejects.toThrow(/HTTP startup is blocked/i);
      const { rows: targetColumns } = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_name='light_points' AND column_name IN ('inventory_number','geom')`,
      );
      expect(targetColumns).toHaveLength(0);
      const { rows: ledger } = await pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version',
      );
      expect(ledger).toEqual([{ version: '0001' }]);
      const { rows: extension } = await pool.query<{ extension: string | null }>(
        `SELECT (SELECT extname FROM pg_extension WHERE extname='postgis') AS extension`,
      );
      expect(extension[0].extension).toBeNull();
    } finally {
      await pool.end();
    }
  });
});

function edgeTrimVector(): { input: string; expected: string } {
  const points = [
    0x0009,
    0x000a,
    0x000b,
    0x000c,
    0x000d,
    0x0020,
    0x00a0,
    0x1680,
    ...Array.from({ length: 11 }, (_, index) => 0x2000 + index),
    0x2028,
    0x2029,
    0x202f,
    0x205f,
    0x3000,
    0xfeff,
  ];
  const edges = points.map((point) => String.fromCodePoint(point)).join('');
  return { input: `${edges}Cafe\u0301${edges}`, expected: 'Café' };
}
