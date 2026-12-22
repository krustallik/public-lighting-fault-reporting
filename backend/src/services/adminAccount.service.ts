import bcrypt from 'bcrypt';
import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';
import { inTransaction } from '../db/transaction.js';
import { isAcceptablePassword, normalizeAdminAccount, type AdminAccountInput } from '../domain/adminAccountRules.js';
import { AppError } from '../utils/AppError.js';

export interface AdminActor {
  id: number;
  username: string;
}

export interface AdminAccount {
  id: number;
  username: string;
  fullName: string | null;
  createdAt: Date;
  /** The first account of all. It manages the others and cannot be deleted. */
  isMain: boolean;
}

/** Everybody has the same rights over the lamps; only the first administrator manages the accounts of the others. */
const IS_MAIN = 'id = (SELECT min(id) FROM admins)';

async function record(client: PoolClient, actor: AdminActor, action: string, account: AdminActor): Promise<void> {
  await client.query(
    `INSERT INTO admin_activity_logs (admin_id, action, entity_type, entity_id, details, actor_username_snapshot)
     VALUES ($1, $2, 'admin', $3, jsonb_build_object('username', $4::text), $5)`,
    [actor.id, action, account.id, account.username, actor.username],
  );
}

export async function listAdmins(): Promise<AdminAccount[]> {
  const { rows } = await pool.query<AdminAccount>(
    `SELECT id, username, full_name AS "fullName", created_at AS "createdAt", ${IS_MAIN} AS "isMain" FROM admins ORDER BY id`,
  );
  return rows;
}

export async function provisionAdmin(input: AdminAccountInput, actor: AdminActor): Promise<AdminActor> {
  const account = normalizeAdminAccount(input);
  if (!account) throw new AppError(400, 'Neplatné údaje administrátora');
  const { username, password, fullName } = account;
  const passwordHash = await bcrypt.hash(password, 12);
  return inTransaction(pool, async (client) => {
    const {
      rows: [created],
    } = await client.query<{ id: number }>(
      `INSERT INTO admins (username, password_hash, full_name, is_active)
       VALUES ($1, $2, $3, TRUE) ON CONFLICT (username) DO NOTHING RETURNING id`,
      [username, passwordHash, fullName ?? null],
    );
    if (!created) throw new AppError(409, 'Administrátor s týmto menom už existuje');
    await record(client, actor, 'admin_created', { id: created.id, username });
    return { id: created.id, username };
  });
}

/** The account is signed out everywhere: the old password may be known to somebody else. */
export async function changeAdminPassword(id: number, password: string, actor: AdminActor): Promise<void> {
  if (!isAcceptablePassword(password)) throw new AppError(400, 'Heslo musí mať aspoň 12 znakov a najviac 72 bajtov');
  const passwordHash = await bcrypt.hash(password, 12);
  await inTransaction(pool, async (client) => {
    const {
      rows: [changed],
    } = await client.query<{ username: string }>(
      'UPDATE admins SET password_hash = $2 WHERE id = $1 RETURNING username',
      [id, passwordHash],
    );
    if (!changed) throw new AppError(404, 'Administrátor sa nenašiel');
    await client.query('DELETE FROM admin_refresh_sessions WHERE admin_id = $1', [id]);
    await record(client, actor, 'admin_password_changed', { id, username: changed.username });
  });
}

/** What the account did stays in the logs under its name. */
export async function deleteAdmin(id: number, actor: AdminActor): Promise<void> {
  await inTransaction(pool, async (client) => {
    const {
      rows: [account],
    } = await client.query<{ username: string; isMain: boolean }>(
      `SELECT username, ${IS_MAIN} AS "isMain" FROM admins WHERE id = $1`,
      [id],
    );
    if (!account) throw new AppError(404, 'Administrátor sa nenašiel');
    if (account.isMain) throw new AppError(409, 'Prvého administrátora nemožno zmazať');
    await client.query('DELETE FROM admins WHERE id = $1', [id]);
    await record(client, actor, 'admin_deleted', { id, username: account.username });
  });
}
