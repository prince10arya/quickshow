import type { AccessTokenPayload } from '../modules/auth/auth.types.js';

declare global {
  namespace Express {
    interface Request {
      /** Set by `protect` / `optionalProtect` once a bearer token has been verified. */
      user?: AccessTokenPayload;
      /** Set by the `validate` middleware. Read it with `getValidated`. */
      validated?: { body?: unknown; params?: unknown; query?: unknown };
    }
  }
}

export {};
