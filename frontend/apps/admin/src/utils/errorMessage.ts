/** The Slovak text of a refused request, or `fallback` for anything unexpected. */
export function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}
