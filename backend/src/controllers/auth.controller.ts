import { AUTH_COOKIE } from '../config/auth.js';
import * as authService from '../services/auth.service.js';
import type { LoginInput } from '../types/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const login = asyncHandler(async (req, res) => {
  const { username, password } = (req.body ?? {}) as Partial<Record<keyof LoginInput, unknown>>;
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    res.status(400).json({ success: false, message: 'Zadajte používateľské meno a heslo' });
    return;
  }
  const admin = await authService.login({ username: username.trim(), password }, res);
  res.json({ success: true, data: admin });
});

export const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.[AUTH_COOKIE.refresh];
  if (!token) {
    res.status(401).json({ success: false, message: 'Refresh token missing' });
    return;
  }
  const admin = await authService.refreshTokens(token, res);
  res.json({ success: true, data: admin });
});

export const logout = asyncHandler(async (req, res) => {
  const refreshToken = req.cookies?.[AUTH_COOKIE.refresh];
  await authService.logout(refreshToken, res);
  res.json({ success: true, message: 'Logged out' });
});

/**
 * Returns the current admin, or null for a visitor who is not signed in. When only the short token has expired
 * the answer is 401, so that the page renews the session instead of asking for the password.
 */
export const me = asyncHandler(async (req, res) => {
  const token = req.cookies?.[AUTH_COOKIE.access];
  const admin = token ? await authService.getAdminFromAccessToken(token).catch(() => null) : null;
  if (!admin && req.cookies?.[AUTH_COOKIE.refresh]) {
    res.status(401).json({ success: false, message: 'Access token expired' });
    return;
  }
  res.json({ success: true, data: admin });
});
