import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

const WINDOW_MS = 15 * 60 * 1000;
const FAILURES_PER_NAME = 20;
/** Colleagues in one office share an address, so this stops only somebody who keeps trying other names. */
const FAILURES_PER_ADDRESS = 100;

const shared = {
  windowMs: WINDOW_MS,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, message: 'Priveľa pokusov o prihlásenie. Skúste to znova o 15 minút.' },
};

function attemptedName({ body }: Request): string {
  const username: unknown = (body as { username?: unknown } | undefined)?.username;
  return typeof username === 'string' ? username.trim().toLowerCase().slice(0, 100) : '';
}

/** Counts only failed attempts: one administrator's wrong password must not stop another one. */
export const createLoginRateLimit = (): RequestHandler[] => [
  rateLimit({ ...shared, limit: FAILURES_PER_ADDRESS, standardHeaders: false }),
  rateLimit({
    ...shared,
    limit: FAILURES_PER_NAME,
    standardHeaders: true,
    keyGenerator: (request) => `${ipKeyGenerator(request.ip ?? '')}|${attemptedName(request)}`,
  }),
];
