import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import { AppError } from '../utils/AppError.js';
import { logUnhandledError } from '../utils/logUnhandledError.js';

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ success: false, message: 'Route not found' });
}

/** Requests the framework itself refuses are the sender's mistake and must not look like ours. */
function explain(error: unknown): AppError | null {
  if (error instanceof AppError) return error.status < 500 ? error : null;
  if (error instanceof MulterError) {
    return error.code === 'LIMIT_FILE_SIZE'
      ? new AppError(413, 'Súbor presahuje limit 16 MiB')
      : new AppError(400, 'Súbor sa nepodarilo nahrať');
  }
  const { type, status, code } = (error ?? {}) as { type?: unknown; status?: unknown; code?: unknown };
  if (type === 'entity.too.large') return new AppError(413, 'Požiadavka je príliš veľká');
  // PostgreSQL cannot store the character with the number zero.
  if (type === 'entity.parse.failed' || code === '22021' || code === '22P05') {
    return new AppError(400, 'Neplatný obsah požiadavky');
  }
  if (typeof status === 'number' && status >= 400 && status < 500) return new AppError(status, 'Neplatná požiadavka');
  return null;
}

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  const known = explain(err);
  if (!known) logUnhandledError(err, req);
  if (res.headersSent) {
    next(err);
    return;
  }
  res.status(known?.status ?? (err instanceof AppError ? err.status : 500)).json({
    success: false,
    message: known?.message ?? 'Internal server error',
    ...(known?.code ? { code: known.code } : {}),
    ...(known?.details !== undefined ? { details: known.details } : {}),
  });
}
