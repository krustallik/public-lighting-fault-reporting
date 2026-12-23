import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';
import { AUTH_COOKIE, authConfig } from '../config/auth.js';
import type { AdminJwtPayload, AdminUser, LoginInput } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import { setAuthCookies, clearAuthCookies } from '../utils/cookies.js';
import type { Response } from 'express';
import { logAdminActivity } from './adminActivity.service.js';

/** A valid hash that no password matches. */
const HASH_OF_NOTHING = bcrypt.hashSync(crypto.randomUUID(), 12);

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Ties a token to the password it was given for: after a change of the password it stops working at once. */
function passwordMark(passwordHash: string): string {
  return hashToken(passwordHash).slice(0, 16);
}

function signAccessToken({ admin, passwordHash }: StoredAdmin): string {
  const payload: AdminJwtPayload = {
    sub: admin.id,
    username: admin.username,
    type: 'access',
    pwd: passwordMark(passwordHash),
  };
  return jwt.sign(payload, authConfig.jwtSecret, { expiresIn: 3600 });
}

function signRefreshToken(admin: AdminUser, jti: string): string {
  const payload: AdminJwtPayload = {
    sub: admin.id,
    username: admin.username,
    type: 'refresh',
    jti,
  };
  return jwt.sign(payload, authConfig.jwtSecret, { expiresIn: '30d' });
}

async function storeRefreshSession(adminId: number, jti: string, refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + authConfig.refreshMaxAgeMs);

  await pool.query(
    `INSERT INTO admin_refresh_sessions (id, admin_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [jti, adminId, tokenHash, expiresAt],
  );
}

/** False when the session had already ended. */
async function revokeSession(jti: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE admin_refresh_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`,
    [jti],
  );
  return rowCount === 1;
}

interface StoredAdmin {
  admin: AdminUser;
  passwordHash: string;
}

async function findActiveAdmin(column: 'id' | 'username', value: number | string): Promise<StoredAdmin | null> {
  const { rows } = await pool.query<AdminUser & { passwordHash: string }>(
    `SELECT id, username, full_name AS "fullName", id = (SELECT min(id) FROM admins) AS "isMain", password_hash AS "passwordHash"
       FROM admins WHERE ${column} = $1 AND is_active`,
    [value],
  );
  if (!rows[0]) return null;
  const { passwordHash, ...admin } = rows[0];
  return { admin, passwordHash };
}

export async function login(input: LoginInput, res: Response): Promise<AdminUser> {
  const stored = await findActiveAdmin('username', input.username);
  // An unknown name costs the same time as a wrong password.
  const valid = await bcrypt.compare(input.password, stored?.passwordHash ?? HASH_OF_NOTHING);
  if (!stored || !valid) throw new AppError(401, 'Nesprávne používateľské meno alebo heslo');
  const { admin } = stored;

  const accessToken = signAccessToken(stored);
  const jti = crypto.randomUUID();
  const refreshToken = signRefreshToken(admin, jti);
  await storeRefreshSession(admin.id, jti, refreshToken);

  setAuthCookies(res, accessToken, refreshToken);

  await logAdminActivity(admin.id, 'login', null, null, { username: admin.username });

  return admin;
}

export async function refreshTokens(refreshToken: string, res: Response): Promise<AdminUser> {
  const payload = readRefreshToken(refreshToken);
  if (!payload?.jti) throw new AppError(401, 'Neplatný obnovovací token');

  const tokenHash = hashToken(refreshToken);
  const { rows } = await pool.query<{
    id: string;
    admin_id: number;
    expires_at: Date;
    revoked_at: Date | null;
  }>(
    `SELECT id, admin_id, expires_at, revoked_at FROM admin_refresh_sessions
     WHERE id = $1 AND token_hash = $2`,
    [payload.jti, tokenHash],
  );

  const session = rows[0];
  if (!session || session.revoked_at || session.expires_at < new Date()) {
    throw new AppError(401, 'Relácia vypršala alebo bola zrušená');
  }

  const stored = await findActiveAdmin('id', session.admin_id);
  if (!stored) throw new AppError(401, 'Administrátor sa nenašiel');
  const { admin } = stored;

  await revokeSession(payload.jti);

  const accessToken = signAccessToken(stored);
  const newJti = crypto.randomUUID();
  const newRefresh = signRefreshToken(admin, newJti);
  await storeRefreshSession(admin.id, newJti, newRefresh);

  setAuthCookies(res, accessToken, newRefresh);

  return admin;
}

/** Ends the session of this browser; works also when the short access token has already expired. */
export async function logout(refreshToken: string | undefined, res: Response): Promise<void> {
  const session = refreshToken ? readRefreshToken(refreshToken) : null;
  if (session?.jti && (await revokeSession(session.jti))) {
    await logAdminActivity(session.sub, 'logout', null, null, {});
  }
  clearAuthCookies(res);
}

function readRefreshToken(token: string): AdminJwtPayload | null {
  try {
    const payload = jwt.verify(token, authConfig.jwtSecret) as unknown as AdminJwtPayload;
    return payload.type === 'refresh' && payload.jti ? payload : null;
  } catch {
    return null;
  }
}

export function verifyAccessToken(token: string): AdminJwtPayload {
  let payload: AdminJwtPayload;
  try {
    payload = jwt.verify(token, authConfig.jwtSecret) as unknown as AdminJwtPayload;
  } catch {
    throw new AppError(401, 'Prihlásenie už neplatí');
  }
  if (payload.type !== 'access') throw new AppError(401, 'Neplatný prístupový token');
  return payload;
}

export async function getAdminFromAccessToken(token: string): Promise<AdminUser> {
  const payload = verifyAccessToken(token);
  const stored = await findActiveAdmin('id', payload.sub);
  if (!stored || payload.pwd !== passwordMark(stored.passwordHash)) throw new AppError(401, 'Prihlásenie už neplatí');
  return stored.admin;
}

export { AUTH_COOKIE };
