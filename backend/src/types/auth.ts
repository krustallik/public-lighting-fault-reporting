export interface AdminJwtPayload {
  sub: number;
  username: string;
  type: 'access' | 'refresh';
  jti?: string;
  /** Only in access tokens. */
  pwd?: string;
}

export interface AdminUser {
  id: number;
  username: string;
  fullName: string | null;
  /** The first administrator, who manages the accounts of the others. */
  isMain: boolean;
}

export interface LoginInput {
  username: string;
  password: string;
}
