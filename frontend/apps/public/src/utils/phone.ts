/**
 * Accepts the ways people write a number of any country and returns the international one, or null.
 * A number without the country code is taken as Slovak. The server follows the same rule (`backend/src/utils/phone.ts`).
 */
export function normalizePhone(value: string): string | null {
  let digits = value.replace(/[\s\u00a0().\-–/]/g, '');
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`;
  else if (/^0[1-9]\d{8}$/.test(digits)) digits = `+421${digits.slice(1)}`;
  else if (/^421\d{9}$/.test(digits)) digits = `+${digits}`;
  // People write +421 (0)905 as well.
  digits = digits.replace(/^\+4210(?=\d{9}$)/, '+421');
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
