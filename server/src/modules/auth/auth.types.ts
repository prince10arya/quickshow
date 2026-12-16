import type { PublicUser, UserRole } from '../users/users.types.js';

/** What `protect` attaches to `req.user` once the Bearer token is verified. */
export interface AuthUser {
  /** User id. Named `sub` because every controller already reads `req.user.sub`. */
  sub: string;
  role: UserRole;
}

export type LoginResult = {
  user: PublicUser;
  /** Signed JWT. The client sends it back as `Authorization: Bearer <token>`. */
  token: string;
};
