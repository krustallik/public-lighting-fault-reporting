import pg from 'pg';
import { port, required, requiredSecret, type Env } from '../config/env.js';

/** The connection of the server command for the first administrator; the web process never opens it. */
export function createBootstrapPool(env: Env = process.env): pg.Pool {
  if (env.BOOTSTRAP_DB_USER !== 'lighting_bootstrap') {
    throw new Error('BOOTSTRAP_DB_USER must be the lighting_bootstrap role.');
  }
  return new pg.Pool({
    host: required(env, 'BOOTSTRAP_DB_HOST'),
    port: port(env, 'BOOTSTRAP_DB_PORT'),
    database: required(env, 'BOOTSTRAP_DB_NAME'),
    user: env.BOOTSTRAP_DB_USER,
    password: requiredSecret(env, 'BOOTSTRAP_DB_PASSWORD'),
    max: 1,
    connectionTimeoutMillis: 10000,
    application_name: 'lighting-bootstrap-admin',
  });
}
