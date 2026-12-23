import type { FaultHistoryStore } from '../../src/services/faultHistory/types.js';

export const ATTEMPT_ID = '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf';

export const REPORT_FIELDS = {
  'properties[vyber_sluzby]': '2',
  'properties[tel_cislo]': '+421900000001',
  email: 'resident@example.test',
  locale: 'sk',
  lightPointId: '77',
  submissionAttemptId: ATTEMPT_ID,
};

/** What a photo begins with. */
const JPEG_START = [0xff, 0xd8, 0xff];

/** As many bytes as asked for, looking like a photo. */
export function photoBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(JPEG_START.slice(0, length));
  return bytes;
}

/** A valid report; `undefined` leaves the field out. */
export function reportForm(
  fields: Record<string, string | undefined> = {},
  files: Array<{ name: string; bytes: number }> = [],
): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...REPORT_FIELDS, ...fields })) {
    if (value !== undefined) form.append(key, value);
  }
  for (const { name, bytes } of files) {
    form.append('files[]', new Blob([photoBytes(bytes)], { type: 'image/jpeg' }), name);
  }
  return form;
}

/** Accepts every report without a database. */
export const acceptingHistory: FaultHistoryStore = {
  async recordSubmission(_input, authorize) {
    if (authorize && !(await authorize({} as never))) return { authorized: false };
    return { authorized: true, automaticNotes: [] };
  },
  async listHistory() {
    return { items: [], total: 0 };
  },
};
