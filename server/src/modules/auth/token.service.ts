import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { USER_ROLES, type UserRole } from '../users/users.types.js';
import type { AuthUser } from './auth.types.js';

const ALGORITHM = 'HS256';
/** A login lasts 7 days. There is no refresh token: after that the user signs in again. */
export const TOKEN_TTL = '7d';

const isUserRole = (value: unknown): value is UserRole => USER_ROLES.some((role) => role === value);

export const tokenService = {
  sign(user: { _id: string; role: UserRole }): string {
    return jwt.sign({ role: user.role }, env.JWT_SECRET, { algorithm: ALGORITHM, subject: user._id, expiresIn: TOKEN_TTL });
  },

  /** Returns the token's user, or null when it is malformed, forged or expired. */
  verify(token: string): AuthUser | null {
    try {
      // Pin the algorithm so a token cannot pick `none` or a different one.
      const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: [ALGORITHM] });
      if (typeof payload === 'string') return null;
      const { sub, role } = payload;
      if (typeof sub !== 'string' || !isUserRole(role)) return null;
      return { sub, role };
    } catch {
      return null;
    }
  },
};
