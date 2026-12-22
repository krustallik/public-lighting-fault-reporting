import type { NextFunction, Request, Response } from 'express';
import { AUTH_COOKIE } from '../config/auth.js';
import * as authService from '../services/auth.service.js';
import type { LoginInput } from '../types/auth.js';
import { provisionAdmin } from '../services/adminAccount.service.js';

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { username, password } = req.body as LoginInput;
    if (!username?.trim() || !password) {
      res.status(400).json({ success: false, message: 'Username and password required' });
      return;
    }
    const admin = await authService.login({ username: username.trim(), password }, res);
    res.json({
      success: true,
      data: { id: admin.id, username: admin.username, fullName: admin.fullName },
    });
  } catch (err) {
    next(err);
  }
}

export async function refresh(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = req.cookies?.[AUTH_COOKIE.refresh];
    if (!token) {
      res.status(401).json({ success: false, message: 'Refresh token missing' });
      return;
    }
    const admin = await authService.refreshTokens(token, res);
    res.json({
      success: true,
      data: { id: admin.id, username: admin.username, fullName: admin.fullName },
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const refreshToken = req.cookies?.[AUTH_COOKIE.refresh];
    await authService.logout(refreshToken, res, req.admin?.id);
    res.json({ success: true, message: 'Logged out' });
  } catch (err) {
    next(err);
  }
}

/**
 * Returns the current admin, or null for a visitor who is not signed in. When only the short token has expired
 * the answer is 401, so that the page renews the session instead of asking for the password.
 */
export async function me(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = req.cookies?.[AUTH_COOKIE.access];
    const admin = token ? await authService.getAdminFromAccessToken(token).catch(() => null) : null;
    if (!admin && req.cookies?.[AUTH_COOKIE.refresh]) {
      res.status(401).json({ success: false, message: 'Access token expired' });
      return;
    }
    res.json({ success: true, data: admin });
  } catch (err) {
    next(err);
  }
}

/** Provisioning is available only to an existing authenticated administrator. */
export async function createAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { username?: unknown; password?: unknown; fullName?: unknown };
    if (typeof body.username !== 'string' || typeof body.password !== 'string' ||
      (body.fullName !== undefined && typeof body.fullName !== 'string') || !req.admin) {
      res.status(400).json({ success: false, message: 'Neplatné údaje administrátora' });
      return;
    }
    const created = await provisionAdmin({ username: body.username, password: body.password,
      ...(typeof body.fullName === 'string' ? { fullName: body.fullName } : {}) },
    { id: req.admin.id, username: req.admin.username });
    res.status(201).json({ success: true, data: created });
  } catch (err) { next(err); }
}
