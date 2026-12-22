import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminPool, initialProvisioningSql, required, reservedRoleNames } from '../support/applicationRoles.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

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
      [[...reservedRoleNames, parentRole]],
    );
    if (existing.rows.length) throw new Error('Refusing to alter pre-existing role names in the test cluster.');

    await maintenance.query(`CREATE ROLE ${parentRole} NOLOGIN CREATEDB`);
    createdParentRole = true;
    await maintenance.query(
      'CREATE ROLE lighting_runtime LOGIN NOINHERIT CREATEDB NOSUPERUSER NOCREATEROLE NOREPLICATION NOBYPASSRLS',
    );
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
         FROM pg_roles runtime WHERE runtime.rolname = 'lighting_runtime'`,
      [parentRole],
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
      [parentRole, reservedRoleNames],
    );
    expect(after.rows).toEqual([{ rolcreatedb: true, member: true, role_count: '1' }]);
  });
});
