import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({
  connect: vi.fn(),
  hash: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock('../../src/db/pool.js', () => ({ pool: { connect: database.connect, query: database.query } }));
vi.mock('bcrypt', () => ({ default: { hash: database.hash } }));

import { changeAdminPassword, provisionAdmin } from '../../src/services/adminAccount.service.js';

beforeEach(() => {
  Object.values(database).forEach((mock) => mock.mockReset());
  database.connect.mockResolvedValue({ query: database.query, release: database.release });
  database.hash.mockResolvedValue('synthetic-password-hash');
  database.query.mockImplementation(async (sql: string) => {
    if (sql.includes('INSERT INTO admins')) return { rows: [{ id: 42 }] };
    return { rows: [] };
  });
});

describe('provisionAdmin', () => {
  const actor = { id: 7, username: 'existing-admin' };

  it.each([
    [{ username: 'ab', password: 'long-enough-password' }],
    [{ username: 'new-admin', password: 'short' }],
    [{ username: 'new-admin', password: 'x'.repeat(73) }],
    [{ username: 'new-admin', password: 'ž'.repeat(37) }],
    [{ username: 'new-admin', password: 'long-enough-password', fullName: ' ' }],
    [{ username: 'new-admin', password: 'long-enough-password', fullName: 'x'.repeat(201) }],
  ])('rejects invalid fields before connecting', async (input) => {
    await expect(provisionAdmin(input, actor)).rejects.toMatchObject({
      status: 400,
      message: 'Neplatné údaje administrátora',
    });
    expect(database.connect).not.toHaveBeenCalled();
    expect(database.hash).not.toHaveBeenCalled();
  });

  it('stores a hash, nullable optional name, and actor-attributed creation audit in one transaction', async () => {
    await expect(
      provisionAdmin({ username: '  new-admin  ', password: 'correct-horse-battery-staple' }, actor),
    ).resolves.toEqual({ id: 42, username: 'new-admin' });

    expect(database.hash).toHaveBeenCalledWith('correct-horse-battery-staple', 12);
    expect(database.query.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/).slice(0, 2).join(' '))).toEqual([
      'BEGIN',
      'INSERT INTO',
      'INSERT INTO',
      'COMMIT',
    ]);
    expect(database.query.mock.calls[1]?.[1]).toEqual(['new-admin', 'synthetic-password-hash', null]);
    expect(database.query.mock.calls[2]?.[1]).toEqual([actor.id, 'admin_created', 42, 'new-admin', actor.username]);
    expect(database.release).toHaveBeenCalledOnce();
  });

  it('trims the full name and refuses a name that is taken', async () => {
    database.query.mockResolvedValue({ rows: [] });
    await expect(
      provisionAdmin(
        { username: 'new-admin', password: 'correct-horse-battery-staple', fullName: '  New Admin  ' },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409, message: 'Administrátor s týmto menom už existuje' });
    expect(database.query.mock.calls[1]?.[1]).toEqual(['new-admin', 'synthetic-password-hash', 'New Admin']);
    expect(database.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
    expect(database.release).toHaveBeenCalledOnce();
  });

  it('rolls back and rethrows unexpected insertion and audit failures without leaking the client', async () => {
    const error = new Error('audit storage unavailable');
    database.query.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN') return { rows: [] };
      if (sql.includes('INSERT INTO admin_activity_logs')) throw error;
      if (sql.includes('INSERT INTO admins')) return { rows: [{ id: 42 }] };
      return { rows: [] };
    });

    await expect(
      provisionAdmin({ username: 'new-admin', password: 'correct-horse-battery-staple' }, actor),
    ).rejects.toBe(error);
    expect(database.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
    expect(database.release).toHaveBeenCalledOnce();
  });
});

describe('changeAdminPassword', () => {
  it.each(['short', 'x'.repeat(73), 'ž'.repeat(37)])(
    'refuses a password that is too short or too long for bcrypt',
    async (password) => {
      await expect(changeAdminPassword(2, password, { id: 1, username: 'first' })).rejects.toMatchObject({
        status: 400,
      });
      expect(database.connect).not.toHaveBeenCalled();
    },
  );
});
