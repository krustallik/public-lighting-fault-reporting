import type { Request } from 'express';

/**
 * One line that says where a request failed: route pattern, kind of error, place in our code.
 * Messages, bodies and the values in the address may hold personal data or secrets and are left out.
 */
export function logUnhandledError(error: unknown, request: Request): void {
  const route = (request.route as { path?: unknown } | undefined)?.path;
  const code =
    error instanceof Error && 'code' in error && typeof error.code === 'string' && /^\w{1,40}$/.test(error.code)
      ? ` ${error.code}`
      : '';
  const place =
    error instanceof Error
      ? /^\s+at .*?((?:src|dist|tests)\/[\w./-]+:\d+:\d+)\)?$/m.exec(error.stack ?? '')?.[1]
      : undefined;
  console.error(
    `Unhandled API error: ${[
      `${request.method} ${request.baseUrl}${typeof route === 'string' ? route : ' (no route)'}`,
      error instanceof Error ? `${error.name}${code}` : typeof error,
      ...(place ? [place] : []),
    ].join(' · ')}`,
  );
}
