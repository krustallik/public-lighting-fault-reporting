/** The largest value of a PostgreSQL `integer`, the type of every record number here. */
export const MAX_RECORD_ID = 2_147_483_647;

/** A record number from a request, or null when no record can have it. */
export function parseRecordId(value: unknown): number | null {
  if (!/^[1-9]\d{0,9}$/.test(String(value))) return null;
  const id = Number(value);
  return id <= MAX_RECORD_ID ? id : null;
}

/** A whole number between the limits; anything that is not a number becomes the fallback. */
export function clampInteger(value: number | undefined, minimum: number, maximum: number, fallback: number): number {
  return value === undefined || Number.isNaN(value)
    ? fallback
    : Math.min(maximum, Math.max(minimum, Math.trunc(value)));
}

/** A number or numeric text; everything else, also an empty value, is NaN instead of a silent zero. */
export function readNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
}

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
