import bcrypt from 'bcrypt';
import type { Pool, PoolClient } from 'pg';
import { inTransaction } from '../db/transaction.js';
import { isAcceptablePassword, normalizeAdminAccount, type AdminAccountInput } from '../domain/adminAccountRules.js';

const LOCK = [1_701_669_235, 17] as const;

const INVALID =
  'The name needs 3 to 80 letters, digits, dots, underscores or hyphens; the password 12 characters or more, at most 72 bytes.';

export interface FirstAdmin {
  id: number;
  username: string;
}

type Database = Pick<Pool, 'connect' | 'query'>;

export async function findFirstAdmin(database: Pick<Pool, 'query'> | PoolClient): Promise<FirstAdmin | null> {
  const { rows } = await database.query<FirstAdmin>('SELECT id, username FROM admins ORDER BY id LIMIT 1');
  return rows[0] ?? null;
}

async function record(client: PoolClient, action: string, id: number): Promise<void> {
  await client.query(
    `INSERT INTO admin_activity_logs (admin_id, action, entity_type, entity_id, details) VALUES (NULL, $1, 'admin', $2, '{}'::jsonb)`,
    [action, id],
  );
}

/** Run on the server, as the database role that can do nothing else. */
export async function createFirstAdmin(database: Database, input: AdminAccountInput): Promise<FirstAdmin> {
  const account = normalizeAdminAccount(input);
  if (!account) throw new Error(INVALID);
  const passwordHash = await bcrypt.hash(account.password, 12);
  return inTransaction(database, async (client) => {
    // Two commands at once must not create two first administrators.
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [...LOCK]);
    if (await findFirstAdmin(client)) throw new Error('An administrator already exists.');
    const {
      rows: [created],
    } = await client.query<{ id: number }>(
      'INSERT INTO admins (username, password_hash, full_name) VALUES ($1, $2, $3) RETURNING id',
      [account.username, passwordHash, account.fullName ?? null],
    );
    await record(client, 'bootstrap_admin_created', created.id);
    return { id: created.id, username: account.username };
  });
}

/** For a forgotten password. Signs the first administrator out everywhere. */
export async function resetFirstAdminPassword(database: Database, password: string): Promise<FirstAdmin> {
  if (!isAcceptablePassword(password)) throw new Error(INVALID);
  const passwordHash = await bcrypt.hash(password, 12);
  return inTransaction(database, async (client) => {
    const admin = await findFirstAdmin(client);
    if (!admin) throw new Error('There is no administrator yet.');
    await client.query('UPDATE admins SET password_hash = $2 WHERE id = $1', [admin.id, passwordHash]);
    await client.query('DELETE FROM admin_refresh_sessions WHERE admin_id = $1', [admin.id]);
    await record(client, 'first_admin_password_reset', admin.id);
    return admin;
  });
}
