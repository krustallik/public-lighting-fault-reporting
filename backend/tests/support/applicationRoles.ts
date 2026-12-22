import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

/** The database roles of a real server, for the tests that create them in a disposable cluster. */
export const syntheticRolePasswords = {
  migrator: 'synthetic-migrator-password-only-for-disposable-tests',
  runtime: 'synthetic-runtime-password-only-for-disposable-tests',
  bootstrap: 'synthetic-bootstrap-password-only-for-disposable-tests',
};
export const reservedRoleNames = ['lighting_migrator', 'lighting_runtime', 'lighting_bootstrap'];

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for disposable PostgreSQL production-foundation integration tests.`);
  return value;
}

export function createAdminPool(database: string): pg.Pool {
  return new pg.Pool({
    host: required('DB_HOST'),
    port: Number(required('DB_PORT')),
    database,
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    max: 2,
    connectionTimeoutMillis: 5000,
  });
}

const grantSqlPath = path.resolve(process.cwd(), '../database/production/grant-application-roles.sql');
export const grantSql = fs.readFileSync(grantSqlPath, 'utf8');
const freshRolesSqlPath = path.resolve(process.cwd(), '../database/production/assert-fresh-application-roles.sql');
const freshRolesSql = fs.readFileSync(freshRolesSqlPath, 'utf8');
const createRolesSqlPath = path.resolve(process.cwd(), '../database/production/create-application-roles.sql');
const createRolesSql = fs.readFileSync(createRolesSqlPath, 'utf8');
export const initialProvisioningSql = `BEGIN;\n${freshRolesSql}\n${createRolesSql}\nCOMMIT;`;
