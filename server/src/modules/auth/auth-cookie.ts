import type { CookieOptions } from 'express';
import { SESSION_TTL_MS } from './session.constants.js';

type NodeEnv = 'development' | 'test' | 'production';

export const SESSION_COOKIE = 'qs_session';

/**
 * Attributes for the httpOnly session cookie.
 *
 * - production: the client and API are usually on different sites, so the cookie must be
 *   `SameSite=None; Secure`. Cross-site request forgery is then blocked by the origin guard.
 * - everywhere else: the client (localhost:5173) and API (localhost:<PORT>) are same-site, so
 *   `SameSite=Lax` is enough. `SameSite=None` without `Secure` must not be used: Chrome and Edge
 *   reject it, the cookie is never stored, and the user is logged out on every page refresh.
 */
export const sessionCookieOptions = (nodeEnv: NodeEnv, maxAgeMs: number = SESSION_TTL_MS): CookieOptions => {
  const isProduction = nodeEnv === 'production';
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
};

/** Options for `res.clearCookie`: the same attributes the cookie was set with, minus maxAge. */
export const sessionCookieClearOptions = (nodeEnv: NodeEnv): CookieOptions => {
  const { maxAge: _maxAge, ...options } = sessionCookieOptions(nodeEnv);
  return options;
};
