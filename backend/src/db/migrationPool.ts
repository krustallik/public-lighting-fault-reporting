import pg from 'pg';
import { port, required, requiredSecret, type Env } from '../config/env.js';

/** The connection of the migration command; the web process never opens it. */
export function createMigrationPool(env: Env = process.env): pg.Pool {
  const production = env.NODE_ENV === 'production';
  const prefix = production ? 'MIGRATION_DB_' : 'DB_';
  const user = required(env, `${prefix}USER`);
  if (production && user !== 'lighting_migrator') {
    throw new Error('MIGRATION_DB_USER must be the lighting_migrator role.');
  }
  return new pg.Pool({
    host: required(env, `${prefix}HOST`),
    port: port(env, `${prefix}PORT`),
    database: required(env, `${prefix}NAME`),
    user,
    password: requiredSecret(env, `${prefix}PASSWORD`),
    max: 1,
    connectionTimeoutMillis: 10000,
    application_name: 'lighting-migrator',
  });
}
