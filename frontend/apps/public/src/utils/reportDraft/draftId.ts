/** Everything the browser keeps is stored under this id, so nothing else may become part of a key. */
export function isDraftId(value: string | null | undefined): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

export function createReportDraftId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  throw new Error('Secure browser randomness is unavailable.');
}

export function getReportDraftId(search: string): string | null {
  const candidate = new URLSearchParams(search).get('draft');
  return isDraftId(candidate) ? candidate : null;
}

export function getReportDraftStep(search: string): 1 | 2 | 3 | null {
  const candidate = Number(new URLSearchParams(search).get('step'));
  return candidate === 1 || candidate === 2 || candidate === 3 ? candidate : null;
}
