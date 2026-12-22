import bcrypt from 'bcrypt';
import pg from 'pg';
import { runMigrations } from '../../src/db/migrate.js';
import { pool as applicationPool } from '../../src/db/pool.js';
import { resetE2EDatabase } from './resetDatabase.js';
import { assertDisposableDatabase } from './disposableDatabase.js';

const { Pool } = pg;
const databaseName = process.env.DB_NAME ?? '';

async function prepare(): Promise<void> {
  assertDisposableDatabase(process.env);
  const connection = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  };
  const control = new Pool({ ...connection, database: 'postgres' });
  try {
    const { rows } = await control.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1) AS exists',
      [databaseName],
    );
    if (!rows[0]?.exists) {
      await control.query(`CREATE DATABASE "${databaseName}"`);
    }
  } finally {
    await control.end();
  }

  // In production the database administrator creates it.
  await applicationPool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
  await runMigrations(applicationPool);

  await resetE2EDatabase(applicationPool);
  const passwordHash = await bcrypt.hash('e2e-synthetic-password', 4);
  await applicationPool.query(
    `INSERT INTO admins (username, password_hash, full_name)
     VALUES ('e2e-synthetic-admin', $1, 'E2E Synthetic Admin')`,
    [passwordHash],
  );
  await applicationPool.query(
    `INSERT INTO light_points (inventory_number, geom)
     VALUES ('E2E-SEED-1', ST_SetSRID(ST_MakePoint(21.2611, 48.7164), 4326))`,
  );
  console.log(`The E2E database ${databaseName} is ready.`);
}

try {
  await prepare();
} finally {
  await applicationPool.end();
}
