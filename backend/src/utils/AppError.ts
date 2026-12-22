export class AppError extends Error {
  readonly status: number;
  readonly code?: string;
  /** Extra data the client may show; only ever set for 4xx errors. */
  readonly details?: unknown;

  constructor(status: number, message: string, extra: { code?: string; details?: unknown } = {}) {
    super(message);
    this.status = status;
    this.code = extra.code;
    this.details = extra.details;
    this.name = 'AppError';
  }
}
