import { isDraftId } from './draftId';
import { storedIds } from './draftStore';

const KEY_PREFIX = 'plfr:public-report-verification:v1:';
const PHONE_KEY_PREFIX = 'plfr:public-report-phone-verification:v1:';
const keyOf = (id: string) => `${KEY_PREFIX}${id}`;
const phoneKeyOf = (id: string) => `${PHONE_KEY_PREFIX}${id}`;

export interface StoredReportVerification {
  intentId: string;
  email: string;
  expiresAt: number;
  retryAt: number | null;
  verificationToken: string | null;
}

export interface StoredPhoneVerification {
  intentId: string;
  phone: string;
  expiresAt: number;
  retryAt: number | null;
  verificationToken: string | null;
}

function isUsable(value: Partial<StoredReportVerification>, now: number): value is StoredReportVerification {
  return (
    typeof value.intentId === 'string' &&
    typeof value.email === 'string' &&
    typeof value.expiresAt === 'number' &&
    Number.isFinite(value.expiresAt) &&
    value.expiresAt > now &&
    (value.retryAt === null || (typeof value.retryAt === 'number' && Number.isFinite(value.retryAt))) &&
    (value.verificationToken === null || typeof value.verificationToken === 'string')
  );
}

export function readReportVerification(id: string | null, now = Date.now()): StoredReportVerification | null {
  if (!isDraftId(id)) return null;
  try {
    const serialized = window.sessionStorage.getItem(keyOf(id));
    if (!serialized) return null;
    const value = JSON.parse(serialized) as Partial<StoredReportVerification>;
    if (isUsable(value, now)) return value;
    window.sessionStorage.removeItem(keyOf(id));
    return null;
  } catch {
    return null;
  }
}

/** Kept only for this tab. Without storage the verification still works until the page is reloaded. */
export function saveReportVerification(id: string | null, value: StoredReportVerification | null): void {
  if (!value || value.expiresAt <= Date.now()) {
    removeReportVerification(id);
    return;
  }
  if (!isDraftId(id)) return;
  try {
    window.sessionStorage.setItem(keyOf(id), JSON.stringify(value));
  } catch {
    // The storage is full or switched off.
  }
}

export function removeReportVerification(id: string | null): void {
  if (!isDraftId(id)) return;
  try {
    window.sessionStorage.removeItem(keyOf(id));
    window.sessionStorage.removeItem(phoneKeyOf(id));
  } catch {
    // The storage is switched off, so there is nothing to remove.
  }
}

function isUsablePhone(value: Partial<StoredPhoneVerification>, now: number): value is StoredPhoneVerification {
  return (
    typeof value.intentId === 'string' &&
    typeof value.phone === 'string' &&
    typeof value.expiresAt === 'number' &&
    Number.isFinite(value.expiresAt) &&
    value.expiresAt > now &&
    (value.retryAt === null || (typeof value.retryAt === 'number' && Number.isFinite(value.retryAt))) &&
    (value.verificationToken === null || typeof value.verificationToken === 'string')
  );
}

export function readPhoneVerification(id: string | null, now = Date.now()): StoredPhoneVerification | null {
  if (!isDraftId(id)) return null;
  try {
    const serialized = window.sessionStorage.getItem(phoneKeyOf(id));
    if (!serialized) return null;
    const value = JSON.parse(serialized) as Partial<StoredPhoneVerification>;
    if (isUsablePhone(value, now)) return value;
    window.sessionStorage.removeItem(phoneKeyOf(id));
    return null;
  } catch {
    return null;
  }
}

export function savePhoneVerification(id: string | null, value: StoredPhoneVerification | null): void {
  if (!value || value.expiresAt <= Date.now()) {
    if (isDraftId(id)) {
      try {
        window.sessionStorage.removeItem(phoneKeyOf(id));
      } catch {
        // Storage unavailable.
      }
    }
    return;
  }
  if (!isDraftId(id)) return;
  try {
    window.sessionStorage.setItem(phoneKeyOf(id), JSON.stringify(value));
  } catch {
    // Storage unavailable.
  }
}

/** Removes the verifications that are out of date or whose draft no longer exists. */
export function removeOrphanedVerifications(draftIds: ReadonlySet<string>, now: number): void {
  try {
    for (const id of storedIds(window.sessionStorage, KEY_PREFIX)) {
      if (!draftIds.has(id) || !readReportVerification(id, now)) removeReportVerification(id);
    }
    for (const id of storedIds(window.sessionStorage, PHONE_KEY_PREFIX)) {
      if (!draftIds.has(id) || !readPhoneVerification(id, now)) window.sessionStorage.removeItem(phoneKeyOf(id));
    }
  } catch {
    // The storage is switched off, so there is nothing to remove.
  }
}
