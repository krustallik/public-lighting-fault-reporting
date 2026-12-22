/** What makes an administrator's account acceptable, the same for the admin panel and for the server commands. */

export interface AdminAccountInput {
  username: string;
  password: string;
  fullName?: string;
}

const MIN_PASSWORD_CHARACTERS = 12;
/** bcrypt ignores everything after this. */
const MAX_PASSWORD_BYTES = 72;

export function isAcceptablePassword(password: string): boolean {
  return password.length >= MIN_PASSWORD_CHARACTERS && Buffer.byteLength(password) <= MAX_PASSWORD_BYTES;
}

/** The trimmed account, or null when something in it is not acceptable. */
export function normalizeAdminAccount(input: AdminAccountInput): AdminAccountInput | null {
  const username = input.username.trim();
  const fullName = input.fullName?.trim();
  if (!/^[A-Za-z0-9._-]{3,80}$/.test(username) || !isAcceptablePassword(input.password)) return null;
  if (fullName !== undefined && (fullName.length < 1 || fullName.length > 200)) return null;
  return { username, password: input.password, ...(fullName ? { fullName } : {}) };
}
