import type { UserRole } from '../users/users.types.js';

/** What `protect` attaches to `req.user` once the session cookie is verified. */
export interface AuthUser {
  /** User id. Named `sub` because every controller already reads `req.user.sub`. */
  sub: string;
  role: UserRole;
  sessionId: string;
}

export type SessionMeta = {
  userAgent?: string | undefined;
  ip?: string | undefined;
};

export type NewSession = {
  /** Raw cookie value. It is never stored; only its hash is. */
  token: string;
  expiresAt: Date;
};

export type AuthenticatedSession = {
  user: AuthUser;
  /** True when the expiry was pushed out, so the cookie must be re-sent with a fresh maxAge. */
  renewed: boolean;
  expiresAt: Date;
};
