import type { Pool, PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { createFirstAdmin, resetFirstAdminPassword } from '../../src/services/firstAdmin.service.js';

const validInput = { username: 'synthetic.admin', password: 'synthetic-password-123' };

function database(answer: (sql: string) => { rows: unknown[] } = () => ({ rows: [] })) {
  const query = vi.fn(async (sql: string) => answer(sql));
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }) as unknown as PoolClient);
  return { query, release, connect, pool: { query, connect } as unknown as Pool };
}

describe('the server command for the first administrator', () => {
  it.each([{ username: 'x' }, { password: 'short' }, { password: 'x'.repeat(73) }, { fullName: '  ' }])(
    'refuses %j before touching the database',
    async (wrong) => {
      const { pool, connect } = database();
      await expect(createFirstAdmin(pool, { ...validInput, ...wrong })).rejects.toThrow(/3 to 80 letters/);
      expect(connect).not.toHaveBeenCalled();
    },
  );

  it('takes the lock before it looks whether there is one already, and then changes nothing', async () => {
    const { pool, query, release } = database((sql) => ({
      rows: sql.includes('FROM admins') ? [{ id: 3, username: 'first' }] : [],
    }));
    await expect(createFirstAdmin(pool, validInput)).rejects.toThrow('An administrator already exists.');
    expect(query.mock.calls.map(([sql]) => sql.split(' ').slice(0, 2).join(' '))).toEqual([
      'BEGIN',
      'SELECT pg_advisory_xact_lock($1,',
      'SELECT id,',
      'ROLLBACK',
    ]);
    expect(release).toHaveBeenCalledOnce();
  });

  it('keeps nothing when the record in the log fails', async () => {
    const { pool, query, release } = database((sql) => {
      if (sql.includes('INSERT INTO admin_activity_logs')) throw new Error('synthetic log failure');
      return { rows: sql.includes('INSERT INTO admins') ? [{ id: 8 }] : [] };
    });
    await expect(createFirstAdmin(pool, validInput)).rejects.toThrow('synthetic log failure');
    expect(query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(release).toHaveBeenCalledOnce();
  });

  it('has nobody to give a new password to on an empty server', async () => {
    await expect(resetFirstAdminPassword(database().pool, 'synthetic-password-123')).rejects.toThrow(
      'There is no administrator yet.',
    );
  });
});
