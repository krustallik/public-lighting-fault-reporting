import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import bcrypt from 'bcrypt';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createFirstAdminPool } from '../../src/db/firstAdminPool.js';
import { createMigrationPool } from '../../src/db/migrationPool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createFirstAdmin, resetFirstAdminPassword } from '../../src/services/firstAdmin.service.js';
import { EmailVerificationCrypto } from '../../src/services/emailVerification/emailVerificationCrypto.js';
import { PostgresEmailVerificationStore } from '../../src/services/emailVerification/emailVerificationStore.js';
import { PostgresFaultHistoryStore } from '../../src/services/faultHistory/faultHistoryStore.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

const { Pool } = pg;
const syntheticRolePasswords = {
  migrator: 'synthetic-migrator-password-only-for-disposable-tests',
  runtime: 'synthetic-runtime-password-only-for-disposable-tests',
  bootstrap: 'synthetic-bootstrap-password-only-for-disposable-tests',
};
const reservedRoleNames = ['lighting_migrator', 'lighting_runtime', 'lighting_bootstrap'];

type TestPools = {
  admin: pg.Pool;
  migration: pg.Pool;
  runtime: pg.Pool;
  bootstrap: pg.Pool;
  databaseName: string;
};

let pools: TestPools | undefined;
let firstAdminId: number | undefined;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for disposable PostgreSQL production-foundation integration tests.`);
  return value;
}

function createAdminPool(database: string): pg.Pool {
  return new Pool({
    host: required('DB_HOST'),
    port: Number(required('DB_PORT')),
    database,
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    max: 2,
    connectionTimeoutMillis: 5000,
  });
}

async function clearBootstrapRows(): Promise<void> {
  await pools?.admin.query('TRUNCATE admin_activity_logs, admin_refresh_sessions, admins RESTART IDENTITY CASCADE');
}

const grantSqlPath = path.resolve(process.cwd(), '../database/production/grant-application-roles.sql');
const grantSql = fs.readFileSync(grantSqlPath, 'utf8');
const freshRolesSqlPath = path.resolve(process.cwd(), '../database/production/assert-fresh-application-roles.sql');
const freshRolesSql = fs.readFileSync(freshRolesSqlPath, 'utf8');
const createRolesSqlPath = path.resolve(process.cwd(), '../database/production/create-application-roles.sql');
const createRolesSql = fs.readFileSync(createRolesSqlPath, 'utf8');
const initialProvisioningSql = `BEGIN;\n${freshRolesSql}\n${createRolesSql}\nCOMMIT;`;

async function applyRoleGrants(): Promise<void> {
  await pools?.admin.query(grantSql);
}

async function expectRoleGrantRejection(database: pg.Pool, code: string): Promise<void> {
  const client = await database.connect();
  try {
    await expect(client.query(grantSql)).rejects.toMatchObject({ code });
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }
}

describe.skipIf(!databaseTestsEnabled)('production role-provisioning collision guard', () => {
  const parentRole = `pf_collision_parent_${process.pid}`;
  let maintenance: pg.Pool | undefined;
  let createdParentRole = false;
  let createdRuntimeRole = false;

  beforeAll(async () => {
    const configuredDatabase = required('DB_NAME');
    if (!configuredDatabase.endsWith('_test')) {
      throw new Error('Production-foundation integration may run only when DB_NAME ends with _test.');
    }
    maintenance = createAdminPool('postgres');
    const existing = await maintenance.query<{ rolname: string }>(
      'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])',
      [[...reservedRoleNames, parentRole]]
    );
    if (existing.rows.length) throw new Error('Refusing to alter pre-existing role names in the test cluster.');

    await maintenance.query(`CREATE ROLE ${parentRole} NOLOGIN CREATEDB`);
    createdParentRole = true;
    await maintenance.query('CREATE ROLE lighting_runtime LOGIN NOINHERIT CREATEDB NOSUPERUSER NOCREATEROLE NOREPLICATION NOBYPASSRLS');
    createdRuntimeRole = true;
    await maintenance.query(`GRANT ${parentRole} TO lighting_runtime`);
  }, 30_000);

  afterAll(async () => {
    if (!maintenance) return;
    try {
      if (createdRuntimeRole) {
        await maintenance.query(`REVOKE ${parentRole} FROM lighting_runtime`);
        await maintenance.query('DROP ROLE lighting_runtime');
      }
      if (createdParentRole) await maintenance.query(`DROP ROLE ${parentRole}`);
    } finally {
      await maintenance.end();
      maintenance = undefined;
    }
  }, 30_000);

  it('rejects the canonical provisioning assertion without adopting a hostile existing role', async () => {
    const before = await maintenance!.query<{ rolcreatedb: boolean; member: boolean }>(
      `SELECT runtime.rolcreatedb,
              EXISTS (
                SELECT 1 FROM pg_auth_members m
                JOIN pg_roles granted ON granted.oid = m.roleid
                JOIN pg_roles member ON member.oid = m.member
                WHERE granted.rolname = $1 AND member.rolname = 'lighting_runtime'
              ) AS member
         FROM pg_roles runtime WHERE runtime.rolname = 'lighting_runtime'`, [parentRole]
    );
    expect(before.rows).toEqual([{ rolcreatedb: true, member: true }]);

    const client = await maintenance!.connect();
    try {
      await expect(client.query(initialProvisioningSql)).rejects.toMatchObject({ code: 'P0001' });
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    const after = await maintenance!.query<{ rolcreatedb: boolean; member: boolean; role_count: string }>(
      `SELECT runtime.rolcreatedb,
              EXISTS (
                SELECT 1 FROM pg_auth_members m
                JOIN pg_roles granted ON granted.oid = m.roleid
                JOIN pg_roles member ON member.oid = m.member
                WHERE granted.rolname = $1 AND member.rolname = 'lighting_runtime'
              ) AS member,
              (SELECT count(*)::text FROM pg_roles WHERE rolname = ANY($2::text[])) AS role_count
         FROM pg_roles runtime WHERE runtime.rolname = 'lighting_runtime'`,
      [parentRole, reservedRoleNames]
    );
    expect(after.rows).toEqual([{ rolcreatedb: true, member: true, role_count: '1' }]);
  });
});

describe.skipIf(!databaseTestsEnabled)('production database-role and first-admin foundation', () => {
  beforeAll(async () => {
    const configuredDatabase = required('DB_NAME');
    if (!configuredDatabase.endsWith('_test')) {
      throw new Error('Production-foundation integration may run only when DB_NAME ends with _test.');
    }
    const databaseName = `lighting_pf_${process.pid}_${Math.random().toString(36).slice(2, 8)}_test`;
    const maintenance = createAdminPool('postgres');
    let applicationRolesProvisioned = false;
    let databaseProvisioned = false;
    try {
      const existingRoles = await maintenance.query<{ rolname: string }>(
        'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])', [reservedRoleNames]
      );
      if (existingRoles.rows.length > 0) {
        throw new Error('Refusing to modify pre-existing application role names in the test cluster.');
      }
      await maintenance.query(initialProvisioningSql);
      applicationRolesProvisioned = true;
      await maintenance.query(`ALTER ROLE lighting_migrator PASSWORD '${syntheticRolePasswords.migrator}'`);
      await maintenance.query(`ALTER ROLE lighting_runtime PASSWORD '${syntheticRolePasswords.runtime}'`);
      await maintenance.query(`ALTER ROLE lighting_bootstrap PASSWORD '${syntheticRolePasswords.bootstrap}'`);
      await maintenance.query(`CREATE DATABASE ${databaseName}`);
      databaseProvisioned = true;
    } catch (error) {
      try {
        if (databaseProvisioned) await maintenance.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
        if (applicationRolesProvisioned) {
          await maintenance.query('DROP ROLE lighting_bootstrap');
          await maintenance.query('DROP ROLE lighting_runtime');
          await maintenance.query('DROP ROLE lighting_migrator');
        }
      } finally {
        await maintenance.end();
      }
      throw error;
    }

    const admin = createAdminPool(databaseName);
    await admin.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
    await admin.query('CREATE EXTENSION IF NOT EXISTS postgis');
    await admin.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await admin.query(`GRANT CONNECT ON DATABASE ${databaseName} TO lighting_migrator`);
    await admin.query('GRANT USAGE, CREATE ON SCHEMA public TO lighting_migrator');

    const host = required('DB_HOST');
    const port = required('DB_PORT');
    const migration = createMigrationPool({
      NODE_ENV: 'production',
      MIGRATION_DB_HOST: host,
      MIGRATION_DB_PORT: port,
      MIGRATION_DB_NAME: databaseName,
      MIGRATION_DB_USER: 'lighting_migrator',
      MIGRATION_DB_PASSWORD: syntheticRolePasswords.migrator,
    });
    pools = {
      admin,
      migration,
      runtime: new Pool({
        host, port: Number(port), database: databaseName, user: 'lighting_runtime',
        password: syntheticRolePasswords.runtime, max: 2,
      }),
      bootstrap: createFirstAdminPool({
        NODE_ENV: 'production',
        BOOTSTRAP_DB_HOST: host,
        BOOTSTRAP_DB_PORT: port,
        BOOTSTRAP_DB_NAME: databaseName,
        BOOTSTRAP_DB_USER: 'lighting_bootstrap',
        BOOTSTRAP_DB_PASSWORD: syntheticRolePasswords.bootstrap,
      }),
      databaseName,
    };

    try {
      await runMigrations(migration);
      await applyRoleGrants();
    } finally {
      await maintenance.end();
    }
  }, 120_000);

  afterAll(async () => {
    if (!pools) return;
    const { databaseName } = pools;
    await Promise.all([
      pools.bootstrap.end(), pools.runtime.end(), pools.migration.end(),
      pools.admin.end(),
    ]);
    const maintenance = createAdminPool('postgres');
    try {
      await maintenance.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
      await maintenance.query('DROP ROLE lighting_bootstrap');
      await maintenance.query('DROP ROLE lighting_runtime');
      await maintenance.query('DROP ROLE lighting_migrator');
    } finally {
      await maintenance.end();
    }
    pools = undefined;
  }, 30_000);

  it('runs canonical migrations and proves the three roles have distinct, restricted PostgreSQL identities', async () => {
    const ledger = await pools!.runtime.query('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
    expect(ledger.rows.map((row) => row.version)).toEqual(['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010']);

    const roleIdentities = await Promise.all([
      pools!.migration.query<{ current_user: string }>('SELECT current_user'),
      pools!.runtime.query<{ current_user: string }>('SELECT current_user'),
      pools!.bootstrap.query<{ current_user: string }>('SELECT current_user'),
    ]);
    expect(roleIdentities.map((result) => result.rows[0]?.current_user)).toEqual([
      'lighting_migrator', 'lighting_runtime', 'lighting_bootstrap',
    ]);

    const localHistory = await pools!.runtime.query<{ id: string }>(
      `INSERT INTO public.fault_report_history (submitted_at, service_code, locality, target_kind)
       VALUES (clock_timestamp(), 2, 'Spam', 'manual') RETURNING id::text`
    );
    expect((await pools!.runtime.query(
      'SELECT id FROM public.fault_report_history WHERE id = $1', [localHistory.rows[0]!.id]
    )).rows).toHaveLength(1);
    await expect(pools!.runtime.query(
      'DELETE FROM public.fault_report_history WHERE id = $1', [localHistory.rows[0]!.id]
    )).rejects.toMatchObject({ code: '42501' });

    // Forwarding attempts must show up in the admin log, and the runtime may not rewrite them.
    await pools!.runtime.query(
      "INSERT INTO public.integration_logs (integration_type, status) VALUES ('ausemio-live', 'failed')"
    );
    await expect(pools!.runtime.query('DELETE FROM public.integration_logs')).rejects.toMatchObject({ code: '42501' });

    const attemptId = randomUUID();
    const receipt = await pools!.runtime.query<{ attempt_id: string }>(
      `WITH expiry AS (SELECT clock_timestamp() - interval '1 second' AS at)
       INSERT INTO public.report_submission_attempts (attempt_id, history_id, created_at, expires_at)
       SELECT $1, $2, expiry.at - interval '30 days', expiry.at FROM expiry
       RETURNING attempt_id::text`, [attemptId, localHistory.rows[0]!.id]
    );
    expect(receipt.rows).toEqual([{ attempt_id: attemptId }]);
    expect((await pools!.runtime.query(
      'SELECT attempt_id FROM public.report_submission_attempts WHERE attempt_id = $1', [attemptId]
    )).rows).toHaveLength(1);
    await expect(pools!.runtime.query(
      'UPDATE public.report_submission_attempts SET created_at = created_at WHERE attempt_id = $1', [attemptId]
    )).rejects.toMatchObject({ code: '42501' });
    expect(await new PostgresFaultHistoryStore(pools!.runtime).cleanupExpiredSubmissionAttempts(1)).toBe(1);
    expect((await pools!.runtime.query(
      'SELECT attempt_id FROM public.report_submission_attempts WHERE attempt_id = $1', [attemptId]
    )).rows).toHaveLength(0);

    // The whole forwarding path has to work without the right to change or delete history.
    const lamp = await pools!.runtime.query<{ id: number }>(
      `INSERT INTO public.light_points (inventory_number, geom)
       VALUES ('RUNTIME-DELIVERY', ST_SetSRID(ST_MakePoint(21.2611, 48.7164), 4326)) RETURNING id`
    );
    const runtimeStore = new PostgresFaultHistoryStore(pools!.runtime, () => 'inside');
    const forwarded = { submissionAttemptId: randomUUID(), lightPointId: lamp.rows[0]!.id };
    expect(await runtimeStore.recordSubmission(forwarded, undefined, async () => 'refused')).toMatchObject({ undelivered: true });
    expect(await runtimeStore.recordSubmission(forwarded, undefined, async () => 'unknown')).toMatchObject({ delivery: 'unconfirmed' });
    await runtimeStore.recordInterruptedDeliveries();
    await pools!.runtime.query('DELETE FROM public.light_points WHERE id = $1', [lamp.rows[0]!.id]);

    await expect(pools!.runtime.query('CREATE TABLE public.runtime_must_not_ddl (id integer)'))
      .rejects.toMatchObject({ code: '42501' });
    await expect(pools!.runtime.query('ALTER TABLE public.light_points ADD COLUMN runtime_must_not_ddl integer'))
      .rejects.toMatchObject({ code: '42501' });
    await expect(pools!.runtime.query('CREATE SCHEMA runtime_must_not_ddl'))
      .rejects.toMatchObject({ code: '42501' });
    // The runtime may add, delete and give a new password, but not choose the id, rename or switch an account.
    for (const statement of [
      "INSERT INTO admins (id, username, password_hash) VALUES (999, 'forbidden', 'synthetic')",
      "UPDATE admins SET username = 'renamed' WHERE false",
      'UPDATE admins SET is_active = TRUE WHERE false',
      'TRUNCATE admins CASCADE',
      "SELECT setval('admins_id_seq', 1)",
    ]) {
      await expect(pools!.runtime.query(statement), statement).rejects.toMatchObject({ code: '42501' });
    }
    for (const statement of [
      'SELECT * FROM light_points', 'SELECT password_hash FROM admins', 'SELECT token_hash FROM admin_refresh_sessions',
      'DELETE FROM admins WHERE false', "UPDATE admins SET username = 'renamed' WHERE false",
    ]) {
      await expect(pools!.bootstrap.query(statement), statement).rejects.toMatchObject({ code: '42501' });
    }
    await expect(pools!.bootstrap.query('CREATE TABLE public.bootstrap_must_not_ddl (id integer)'))
      .rejects.toMatchObject({ code: '42501' });
    await expect(pools!.bootstrap.query(
      "INSERT INTO admins (username, password_hash, is_active) VALUES ('forbidden.bootstrap', 'synthetic', TRUE)"
    )).rejects.toMatchObject({ code: '42501' });

    const extension = await pools!.admin.query<{ name: string }>(
      `SELECT versions.name
         FROM pg_available_extension_versions versions
         LEFT JOIN pg_extension installed ON installed.extname = versions.name
        WHERE versions.superuser AND installed.extname IS NULL
        ORDER BY versions.name LIMIT 1`
    );
    expect(extension.rows).toHaveLength(1);
    const safeExtensionName = extension.rows[0].name.replace(/"/g, '""');
    await expect(pools!.runtime.query(`CREATE EXTENSION "${safeExtensionName}"`))
      .rejects.toMatchObject({ code: '42501' });

    const roles = await pools!.admin.query<{
      rolname: string; rolcanlogin: boolean; rolsuper: boolean; rolcreatedb: boolean;
      rolcreaterole: boolean; rolreplication: boolean; rolbypassrls: boolean; rolinherit: boolean;
    }>(
      `SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
              rolreplication, rolbypassrls, rolinherit
         FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname`, [reservedRoleNames]
    );
    expect(roles.rows).toHaveLength(3);
    expect(roles.rows.every((role) => role.rolcanlogin && !role.rolsuper && !role.rolcreatedb
      && !role.rolcreaterole && !role.rolreplication && !role.rolbypassrls && !role.rolinherit)).toBe(true);

    const memberships = await pools!.admin.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_auth_members membership
         JOIN pg_roles granted ON granted.oid = membership.roleid
         JOIN pg_roles member ON member.oid = membership.member
        WHERE granted.rolname = ANY($1::text[]) OR member.rolname = ANY($1::text[])`, [reservedRoleNames]
    );
    expect(memberships.rows[0]?.count).toBe('0');

    const effective = await pools!.admin.query<{ role: string; db_create: boolean; schema_create: boolean }>(
      `SELECT role_name AS role,
              has_database_privilege(role_name, current_database(), 'CREATE') AS db_create,
              has_schema_privilege(role_name, 'public', 'CREATE') AS schema_create
         FROM unnest($1::text[]) AS roles(role_name) ORDER BY role_name`, [reservedRoleNames]
    );
    expect(effective.rows).toEqual([
      { role: 'lighting_bootstrap', db_create: false, schema_create: false },
      { role: 'lighting_migrator', db_create: false, schema_create: true },
      { role: 'lighting_runtime', db_create: false, schema_create: false },
    ]);

    await expectRoleGrantRejection(pools!.runtime, 'P0001');
    await expectRoleGrantRejection(pools!.bootstrap, 'P0001');
    await pools!.admin.query('ALTER ROLE lighting_runtime CREATEDB');
    await expectRoleGrantRejection(pools!.admin, 'P0001');
    await pools!.admin.query('ALTER ROLE lighting_runtime NOCREATEDB');
    await applyRoleGrants();
  });

  it('rejects privileged role membership and proves runtime cannot SET ROLE into it', async () => {
    const privilegedParent = `pf_privileged_parent_${process.pid}`;
    const runtimeClient = await pools!.runtime.connect();
    let parentCreated = false;
    try {
      await pools!.admin.query(`CREATE ROLE ${privilegedParent} NOLOGIN CREATEDB`);
      parentCreated = true;
      await pools!.admin.query(`GRANT ${privilegedParent} TO lighting_runtime`);
      await expectRoleGrantRejection(pools!.admin, 'P0001');
      const membership = await pools!.admin.query<{ member: boolean; can_create_db: boolean }>(
        `SELECT pg_has_role('lighting_runtime', $1, 'MEMBER') AS member,
                (SELECT rolcreatedb FROM pg_roles WHERE rolname = $1) AS can_create_db`, [privilegedParent]
      );
      expect(membership.rows).toEqual([{ member: true, can_create_db: true }]);

      await runtimeClient.query(`SET ROLE ${privilegedParent}`);
      expect((await runtimeClient.query<{ current_user: string }>('SELECT current_user')).rows[0]?.current_user)
        .toBe(privilegedParent);
      await runtimeClient.query('RESET ROLE');
    } finally {
      try {
        await runtimeClient.query('RESET ROLE');
        if (parentCreated) {
          await pools!.admin.query(`REVOKE ${privilegedParent} FROM lighting_runtime`);
          await expect(runtimeClient.query(`SET ROLE ${privilegedParent}`))
            .rejects.toMatchObject({ code: '42501' });
        }
      } finally {
        if (parentCreated) await pools!.admin.query(`DROP ROLE ${privilegedParent}`);
        runtimeClient.release();
      }
    }
    await applyRoleGrants();
  });

  it('reapplies application grants after the retired bootstrap role is NOLOGIN', async () => {
    await pools!.admin.query('ALTER ROLE lighting_bootstrap NOLOGIN');
    try {
      await applyRoleGrants();

      const state = await pools!.admin.query<{
        bootstrap_login: boolean;
        runtime_login: boolean;
        runtime_can_read_history: boolean;
        runtime_can_insert_attempts: boolean;
        runtime_can_delete_attempts: boolean;
      }>(
        `SELECT (SELECT rolcanlogin FROM pg_roles WHERE rolname = 'lighting_bootstrap') AS bootstrap_login,
                (SELECT rolcanlogin FROM pg_roles WHERE rolname = 'lighting_runtime') AS runtime_login,
                has_table_privilege('lighting_runtime', 'public.fault_report_history', 'SELECT') AS runtime_can_read_history,
                has_table_privilege('lighting_runtime', 'public.report_submission_attempts', 'INSERT') AS runtime_can_insert_attempts,
                has_table_privilege('lighting_runtime', 'public.report_submission_attempts', 'DELETE') AS runtime_can_delete_attempts`,
      );
      expect(state.rows).toEqual([{
        bootstrap_login: false,
        runtime_login: true,
        runtime_can_read_history: true,
        runtime_can_insert_attempts: true,
        runtime_can_delete_attempts: true,
      }]);

      for (const roleName of ['lighting_migrator', 'lighting_runtime']) {
        await pools!.admin.query(`ALTER ROLE ${roleName} NOLOGIN`);
        try {
          await expectRoleGrantRejection(pools!.admin, 'P0001');
        } finally {
          await pools!.admin.query(`ALTER ROLE ${roleName} LOGIN`);
        }
      }
    } finally {
      await pools!.admin.query('ALTER ROLE lighting_bootstrap LOGIN');
    }
  });

  it('creates one administrator with a NULL-actor audit event and refuses a second bootstrap', async () => {
    const created = await createFirstAdmin(pools!.bootstrap, {
      username: 'synthetic.first', password: 'synthetic-first-password-123', fullName: 'Synthetic First',
    });
    firstAdminId = created.id;
    const admin = await pools!.admin.query<{ id: number; password_hash: string }>(
      'SELECT id, password_hash FROM admins WHERE id = $1', [created.id]
    );
    expect(admin.rows).toHaveLength(1);
    expect(admin.rows[0].password_hash).not.toBe('synthetic-first-password-123');
    expect(admin.rows[0].password_hash).toMatch(/^\$2[aby]\$/);
    const audit = await pools!.admin.query<{ admin_id: number | null; action: string; entity_id: number }>(
      "SELECT admin_id, action, entity_id FROM admin_activity_logs WHERE action = 'bootstrap_admin_created'"
    );
    expect(audit.rows).toEqual([{ admin_id: null, action: 'bootstrap_admin_created', entity_id: created.id }]);

    await expect(createFirstAdmin(pools!.bootstrap, {
      username: 'synthetic.second', password: 'synthetic-second-password-123',
    })).rejects.toThrow('An administrator already exists.');
    expect((await pools!.admin.query('SELECT id FROM admins')).rows).toHaveLength(1);
  });

  it('replaces a forgotten password of the first administrator and signs them out', async () => {
    await pools!.admin.query(
      "INSERT INTO admin_refresh_sessions (admin_id, token_hash, expires_at) VALUES ($1, 'synthetic', NOW() + INTERVAL '1 day')", [firstAdminId]
    );
    await expect(resetFirstAdminPassword(pools!.bootstrap, 'too-short')).rejects.toThrow(/12 characters/);
    expect(await resetFirstAdminPassword(pools!.bootstrap, 'synthetic-replaced-password'))
      .toEqual({ id: firstAdminId, username: 'synthetic.first' });
    const { rows } = await pools!.admin.query<{ password_hash: string }>('SELECT password_hash FROM admins WHERE id = $1', [firstAdminId]);
    expect(await bcrypt.compare('synthetic-replaced-password', rows[0].password_hash)).toBe(true);
    expect((await pools!.admin.query('SELECT 1 FROM admin_refresh_sessions')).rows).toHaveLength(0);
    expect((await pools!.admin.query("SELECT entity_id FROM admin_activity_logs WHERE action = 'first_admin_password_reset'")).rows)
      .toEqual([{ entity_id: firstAdminId }]);
  });

  it('supports representative inventory, import, audit, and export operations as lighting_runtime', async () => {
    expect(firstAdminId).toBeDefined();
    const envKeys = [
      'NODE_ENV', 'DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'EMAIL_VERIFICATION_ENABLED',
    ] as const;
    const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    process.env.NODE_ENV = 'test';
    process.env.DB_HOST = required('DB_HOST');
    process.env.DB_PORT = required('DB_PORT');
    process.env.DB_NAME = pools!.databaseName;
    process.env.DB_USER = 'lighting_runtime';
    process.env.DB_PASSWORD = syntheticRolePasswords.runtime;
    delete process.env.EMAIL_VERIFICATION_ENABLED;
    vi.resetModules();

    let workerStarted = false;
    let runtimePool: pg.Pool | undefined;
    try {
      const [{ pool }, inventory, adminInventory, imports, worker, exports, activity, accounts] = await Promise.all([
        import('../../src/db/pool.js'),
        import('../../src/services/lightPoints.service.js'),
        import('../../src/services/adminStreetLights.service.js'),
        import('../support/streetLightsImport.js'),
        import('../../src/services/streetLightsImport/importQueueWorker.js'),
        import('../../src/services/streetLightsExport.service.js'),
        import('../../src/services/adminActivity.service.js'),
        import('../../src/services/adminAccount.service.js'),
      ]);
      runtimePool = pool;
      const inventoryNumber = `PF-RUNTIME-${process.pid}-${Date.now()}`;
      const point = await inventory.createLightPoint({
        inventory_number: inventoryNumber,
        latitude: 48.7164,
        longitude: 21.2611,
      }, firstAdminId!, 'synthetic.runtime');
      expect((await inventory.getLightPointById(point.id))?.inventory_number).toBe(inventoryNumber);
      expect((await inventory.getLightPointsInViewport([21.2, 48.6, 21.4, 48.8]))
        .some((row) => row.id === point.id)).toBe(true);
      const updated = await inventory.updateLightPoint(point.id, { latitude: 48.7165 }, firstAdminId!, 'synthetic.runtime');
      expect(Number(updated.latitude)).toBe(48.7165);
      expect((await adminInventory.listStreetLights({ search: inventoryNumber })).items[0]?.id).toBe(point.id);

      await activity.logAdminActivity(firstAdminId!, 'production_foundation_runtime_probe', 'light_point', point.id, {
        evidence: 'synthetic disposable PostgreSQL integration',
      });
      expect((await activity.listAdminActivityLogs(20)).items.some((entry) => entry.action === 'production_foundation_runtime_probe'))
        .toBe(true);

      const secondAdmin = { username: 'synthetic.second', password: 'synthetic-second-password-123', fullName: 'Synthetic Second' };
      const actor = { id: firstAdminId!, username: 'synthetic.first' };
      const createdAdmin = await accounts.provisionAdmin(secondAdmin, actor);
      expect((await pool.query(
        'SELECT id, username, full_name, is_active FROM admins WHERE id = $1', [createdAdmin.id]
      )).rows).toEqual([{ id: createdAdmin.id, username: 'synthetic.second', full_name: 'Synthetic Second', is_active: true }]);
      expect((await activity.listAdminActivityLogs(20)).items.find((entry) => entry.action === 'admin_created'))
        .toMatchObject({ entity_id: createdAdmin.id, entity_name: 'synthetic.second', admin_username: 'synthetic.first' });
      await expect(accounts.provisionAdmin(secondAdmin, actor)).rejects.toMatchObject({ status: 409 });
      expect((await accounts.listAdmins()).map(({ username, isMain }) => [username, isMain]))
        .toEqual([['synthetic.first', true], ['synthetic.second', false]]);
      await accounts.changeAdminPassword(createdAdmin.id, 'synthetic-changed-password', actor);
      await accounts.deleteAdmin(createdAdmin.id, actor);
      expect(await accounts.listAdmins()).toHaveLength(1);

      const importNumber = `${inventoryNumber}-IMPORT`;
      const parsedRows = imports.parseImportSource(Buffer.from(JSON.stringify([{
        inventory_number: importNumber,
        latitude: 48.717,
        longitude: 21.262,
        address: 'Synthetic imported address',
      }])), 'application/json', 'runtime-probe.json');
      const preview = await imports.buildImportPreview(firstAdminId!, 'runtime-probe.json', parsedRows, 'synthetic.runtime');
      expect(preview.summary.toCreate).toBe(1);
      const queued = await imports.confirmImport(firstAdminId!, preview.previewId, false);
      expect(queued.status).toBe('queued');
      await worker.startImportQueueWorker();
      workerStarted = true;

      let batch: Awaited<ReturnType<typeof imports.getImportBatch>> = null;
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        batch = await imports.getImportBatch(queued.batchId);
        if (batch?.status === 'completed' || batch?.status === 'completed_with_errors') break;
        await delay(100);
      }
      expect(batch?.status).toBe('completed');
      const importedRows = await imports.listImportBatchRows(queued.batchId, undefined, 20, 0);
      expect(importedRows.items[0]).toMatchObject({ outcome: 'created', inventory_number: importNumber });
      const imported = await adminInventory.listStreetLights({ search: importNumber });
      expect(imported.items).toHaveLength(1);

      const response = new PassThrough() as PassThrough & {
        statusCode: number;
        setHeader: (name: string, value: string) => void;
        socket?: { destroyed?: boolean };
      };
      const responseHeaders = new Map<string, string>();
      response.setHeader = (name, value) => { responseHeaders.set(name, value); };
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      await exports.streamStreetLightsExport('json', { search: inventoryNumber },
        response as unknown as Parameters<typeof exports.streamStreetLightsExport>[2]);
      const exportBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        items: Array<{ inventory_number: string }>;
      };
      expect(response.statusCode).toBe(200);
      expect(responseHeaders.get('Content-Type')).toMatch('application/json');
      expect(exportBody.items.map((row) => row.inventory_number)).toEqual([inventoryNumber, importNumber]);

      const verificationCrypto = new EmailVerificationCrypto('synthetic-production-foundation-email-verification-key');
      const verificationEmail = 'runtime-email-verification@example.test';
      const verificationIntentId = verificationCrypto.createIntentId();
      const verificationCode = verificationCrypto.createCode();
      const verificationEmailDigest = verificationCrypto.emailDigest(verificationEmail);
      const verificationIpDigest = verificationCrypto.ipDigest('127.0.0.1');
      const verificationStore = new PostgresEmailVerificationStore(runtimePool);
      expect(await verificationStore.createChallenge({
        intentId: verificationIntentId,
        emailDigest: verificationEmailDigest,
        otpDigest: verificationCrypto.otpDigest(verificationIntentId, verificationEmailDigest, verificationCode),
        ipDigest: verificationIpDigest,
      })).toBe('created');
      const verificationToken = verificationCrypto.createVerificationToken();
      expect(await verificationStore.verifyChallenge({
        intentId: verificationIntentId,
        emailDigest: verificationEmailDigest,
        ipDigest: verificationIpDigest,
        otpDigest: verificationCrypto.otpDigest(verificationIntentId, verificationEmailDigest, verificationCode),
        verificationTokenDigest: verificationCrypto.verificationTokenDigest(
          verificationIntentId, verificationEmailDigest, verificationToken,
        ),
      })).toMatchObject({ status: 'verified' });
      const verificationTokenDigest = verificationCrypto.verificationTokenDigest(
        verificationIntentId, verificationEmailDigest, verificationToken,
      );
      expect(await verificationStore.consumeVerification(
        verificationIntentId, verificationEmailDigest, verificationTokenDigest,
      )).toBe(true);
      expect(await verificationStore.consumeVerification(
        verificationIntentId, verificationEmailDigest, verificationTokenDigest,
      )).toBe(false);

      const runtimeIdentity = await runtimePool.query<{ current_user: string }>('SELECT current_user');
      expect(runtimeIdentity.rows[0]?.current_user).toBe('lighting_runtime');
    } finally {
      if (workerStarted) {
        const workerModule = await import('../../src/services/streetLightsImport/importQueueWorker.js');
        await workerModule.stopImportQueueWorker();
      }
      await runtimePool?.end();
      vi.resetModules();
      for (const key of envKeys) {
        const value = previousEnv[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }, 30_000);

  it('uses the advisory lock so concurrent bootstrap processes create at most one admin', async () => {
    await clearBootstrapRows();
    const env = {
      NODE_ENV: 'production',
      BOOTSTRAP_DB_HOST: required('DB_HOST'),
      BOOTSTRAP_DB_PORT: required('DB_PORT'),
      BOOTSTRAP_DB_NAME: pools!.databaseName,
      BOOTSTRAP_DB_USER: 'lighting_bootstrap',
      BOOTSTRAP_DB_PASSWORD: syntheticRolePasswords.bootstrap,
    };
    const secondBootstrap = createFirstAdminPool(env);
    try {
      const results = await Promise.allSettled([
        createFirstAdmin(pools!.bootstrap, { username: 'synthetic.concurrent.a', password: 'synthetic-concurrent-password-a' }),
        createFirstAdmin(secondBootstrap, { username: 'synthetic.concurrent.b', password: 'synthetic-concurrent-password-b' }),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect((await pools!.admin.query('SELECT id FROM admins')).rows).toHaveLength(1);
      expect((await pools!.admin.query("SELECT id FROM admin_activity_logs WHERE action = 'bootstrap_admin_created'")).rows)
        .toHaveLength(1);
    } finally {
      await secondBootstrap.end();
    }
  });

  it('rolls back admin creation if bootstrap audit insertion is denied', async () => {
    await clearBootstrapRows();
    await pools!.admin.query(
      'REVOKE INSERT (admin_id, action, entity_type, entity_id, details) ON TABLE public.admin_activity_logs FROM lighting_bootstrap'
    );
    await expect(createFirstAdmin(pools!.bootstrap, {
      username: 'synthetic.audit.fail', password: 'synthetic-audit-failure-password',
    })).rejects.toMatchObject({ code: '42501' });
    expect((await pools!.admin.query('SELECT id FROM admins')).rows).toHaveLength(0);
    expect((await pools!.admin.query('SELECT id FROM admin_activity_logs')).rows).toHaveLength(0);
    await applyRoleGrants();
  });
});
