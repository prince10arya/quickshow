import type { AuthUser } from '../modules/auth/auth.types.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by the `requestId` middleware. Included in error responses and logs. */
      id?: string;
      /** Set by `protect` / `optionalProtect` once the session cookie has been verified. */
      user?: AuthUser;
      /** Set by the `validate` middleware. Read it with `getValidated`. */
      validated?: { body?: unknown; params?: unknown; query?: unknown };
    }
  }
}

export {};
