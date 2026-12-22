import fs from 'node:fs';
import path from 'node:path';
import type { Pool as PgPool, PoolClient } from 'pg';
import { fileURLToPath } from 'node:url';
import { migrationChecksum } from './migrationChecksum.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
/** Two releases at once must not migrate the same database. */
const MIGRATION_ADVISORY_LOCK = [1_701_669_235, 3] as const;

interface Migration {
  version: string;
  name: string;
  filename: string;
  checksum: string;
  sql: string;
}
interface AppliedMigration {
  version: string;
  name: string;
  checksum: string;
}

class MigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

function loadMigrations(): Migration[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new MigrationError(`Migration directory missing: ${MIGRATIONS_DIR}`);
  }
  const migrations = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((filename) => /^\d{4}_[a-z0-9_-]+\.sql$/.test(filename))
    .sort()
    .map((filename) => {
      const [version, ...rest] = filename.replace(/\.sql$/, '').split('_');
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8');
      return {
        version,
        name: rest.join('_'),
        filename,
        checksum: migrationChecksum(sql),
        sql,
      };
    });
  if (!migrations.length || migrations[0].version !== '0001') {
    throw new MigrationError('Canonical migration chain must begin at 0001.');
  }
  for (let i = 1; i < migrations.length; i += 1) {
    if (Number(migrations[i].version) !== Number(migrations[i - 1].version) + 1) {
      throw new MigrationError(`Migration sequence gap before ${migrations[i].filename}.`);
    }
  }
  return migrations;
}

async function hasMigrationLedger(client: PoolClient): Promise<boolean> {
  const { rows } = await client.query<{ exists: boolean }>(
    `SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists`,
  );
  return rows[0].exists;
}

async function applicationTables(client: PoolClient): Promise<string[]> {
  const { rows } = await client.query<{ table_name: string }>(
    `SELECT c.relname AS table_name
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND c.relname <> 'schema_migrations'
        AND NOT EXISTS (
          SELECT 1 FROM pg_depend d
           JOIN pg_extension e ON e.oid = d.refobjid
           WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
             AND e.extname IN ('postgis', 'postgis_topology', 'postgis_tiger_geocoder', 'fuzzystrmatch', 'plpgsql')
        )
      ORDER BY c.relname`,
  );
  return rows.map((row) => row.table_name);
}

async function createLedger(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function readApplied(client: PoolClient): Promise<AppliedMigration[]> {
  const { rows } = await client.query<AppliedMigration>(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version',
  );
  return rows;
}

async function applyRemaining(client: PoolClient, migrations: Migration[]): Promise<void> {
  await createLedger(client);
  const applied = await readApplied(client);
  const appliedByVersion = new Map(applied.map((row) => [row.version, row]));

  for (const row of applied) {
    const migration = migrations.find((candidate) => candidate.version === row.version);
    if (!migration || migration.name !== row.name || migration.checksum !== row.checksum) {
      throw new MigrationError(`Applied migration checksum/name mismatch at version ${row.version}.`);
    }
  }
  if (applied.length > 0 && !appliedByVersion.has('0001')) {
    throw new MigrationError('Migration ledger does not contain the canonical baseline.');
  }

  for (const migration of migrations) {
    if (appliedByVersion.has(migration.version)) continue;
    try {
      await client.query('BEGIN');
      await client.query(migration.sql);
      await client.query(
        `INSERT INTO schema_migrations(version, name, checksum)
         VALUES ($1, $2, $3)`,
        [migration.version, migration.name, migration.checksum],
      );
      await client.query('COMMIT');
      console.info(`Database migration applied: ${migration.version}_${migration.name}`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw new MigrationError(`Database migration ${migration.filename} failed; HTTP startup is blocked.`, {
        cause: error,
      });
    }
  }
}

async function withMigrationLock<T>(
  database: Pick<PgPool, 'connect'>,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await database.connect();
  let locked = false;
  try {
    await client.query('SELECT pg_advisory_lock($1, $2)', [...MIGRATION_ADVISORY_LOCK]);
    locked = true;
    return await run(client);
  } finally {
    if (locked)
      await client.query('SELECT pg_advisory_unlock($1, $2)', [...MIGRATION_ADVISORY_LOCK]).catch(() => undefined);
    client.release();
  }
}

async function assertUtf8(client: PoolClient): Promise<void> {
  const { rows } = await client.query<{ encoding: string }>("SELECT current_setting('server_encoding') AS encoding");
  if (rows[0].encoding !== 'UTF8') {
    throw new MigrationError(`The database must use UTF8 encoding; found ${rows[0].encoding}. Nothing was changed.`);
  }
}

/** Startup migrations are automatic only for an empty DB or a database with our ledger. */
export async function runMigrations(database: Pick<PgPool, 'connect'>): Promise<void> {
  const migrations = loadMigrations();
  await withMigrationLock(database, async (client) => {
    await assertUtf8(client);
    const ledgerExists = await hasMigrationLedger(client);
    if (!ledgerExists) {
      const tables = await applicationTables(client);
      if (tables.length > 0) {
        throw new MigrationError('This database has tables of another application. Use an empty one.');
      }
      await createLedger(client);
    }
    await applyRemaining(client, migrations);
  });
}

/** The API starts only on a database whose migrations were already applied by the release. */
export async function assertMigrationsCurrent(database: Pick<PgPool, 'query'>): Promise<void> {
  const expected = loadMigrations();
  let applied: AppliedMigration[];
  try {
    applied = (
      await database.query<AppliedMigration>('SELECT version, name, checksum FROM schema_migrations ORDER BY version')
    ).rows;
  } catch {
    throw new MigrationError('The migration ledger is unavailable; run the migrations before starting the API.');
  }
  const current =
    applied.length === expected.length &&
    expected.every((migration, index) => {
      const row = applied[index];
      return row.version === migration.version && row.name === migration.name && row.checksum === migration.checksum;
    });
  if (!current) throw new MigrationError('Database migration ledger does not match the packaged migration chain.');
}
