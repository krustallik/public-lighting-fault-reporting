import express from 'express';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('../../src/services/auth.service.js', async (original) => ({ ...(await original<object>()), login }));

import { AUTH_COOKIE, authConfig } from '../../src/config/auth.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { requireAdmin } from '../../src/middleware/requireAdmin.js';
import { createAdminAuthRouter } from '../../src/routes/adminAuth.routes.js';
import { AppError } from '../../src/utils/AppError.js';
import cookieParser from 'cookie-parser';
import { listen, stopListening } from '../support/httpServer.js';

let url: string;

beforeEach(async () => {
  login.mockReset().mockImplementation(async ({ username, password }: { username: string; password: string }) => {
    if (password !== 'right') throw new AppError(401, 'Nesprávne používateľské meno alebo heslo');
    return { id: 1, username };
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const app = express();
  app.use(cookieParser(), express.json());
  app.use('/auth', createAdminAuthRouter());
  app.get('/private', requireAdmin, (_request, response) => response.json({}));
  app.use(errorHandler);
  url = await listen(app);
});
afterEach(async () => {
  await stopListening();
  vi.restoreAllMocks();
});

async function tryLogin(body: unknown): Promise<number> {
  const response = await fetch(`${url}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  await response.text();
  return response.status;
}

async function repeat(times: number, body: unknown): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < times; i += 1) statuses.push(await tryLogin(body));
  return statuses;
}

describe('the limit of login attempts', () => {
  it('stops guessing the password of one administrator and leaves the colleague next to them alone', async () => {
    const guesses = await repeat(21, { username: 'jana', password: 'wrong' });
    expect(guesses).toEqual([...Array(20).fill(401), 429]);
    expect(await tryLogin({ username: ' JANA ', password: 'right' })).toBe(429);
    expect(await tryLogin({ username: 'peter', password: 'right' })).toBe(200);
  });

  it('does not count successful logins', async () => {
    expect(new Set(await repeat(30, { username: 'jana', password: 'right' }))).toEqual(new Set([200]));
  });

  it('stops an address that keeps changing the names', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 101; i += 1) statuses.push(await tryLogin({ username: `name-${i}`, password: 'wrong' }));
    expect(statuses.filter((status) => status === 401)).toHaveLength(100);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('a login request nobody filled in by hand', () => {
  it.each([
    ['nothing', undefined],
    ['a list', []],
    ['a number for the name', { username: 1, password: 'right' }],
    ['an object for the password', { username: 'jana', password: { $ne: '' } }],
    ['spaces for the name', { username: '  ', password: 'right' }],
  ])('is refused, not a server error: %s', async (_name, body) => {
    expect(await tryLogin(body)).toBe(400);
    expect(login).not.toHaveBeenCalled();
  });
});

describe('a damaged login token', () => {
  it.each([
    ['garbage', 'not-a-token'],
    ['a foreign signature', jwt.sign({ sub: 1, type: 'access' }, 'another-secret-another-secret-another')],
    ['an expired token', jwt.sign({ sub: 1, type: 'access' }, authConfig.jwtSecret, { expiresIn: -1 })],
  ])('asks for a new login: %s', async (_name, token) => {
    const response = await fetch(`${url}/private`, { headers: { Cookie: `${AUTH_COOKIE.access}=${token}` } });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ success: false, message: 'Prihlásenie už neplatí' });
    expect(console.error).not.toHaveBeenCalled();
  });
});
