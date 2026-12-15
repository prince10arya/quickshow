import type { UserRole } from '../users/users.types.js';

export interface TokenClaims {
  sub: string;
  role: UserRole;
}

/** What `jwt.verify` returns for our tokens. */
export interface AccessTokenPayload extends TokenClaims {
  iat: number;
  exp: number;
  iss: string;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
}
