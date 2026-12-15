import type { RequestHandler } from 'express';
import { ApiError } from '../utils/api-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const originOf = (value: string): string | null => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

/**
 * CSRF defence for cookie-authenticated routes. The session cookie is sent automatically by the
 * browser, so a state-changing request must come from the app's own origin.
 *
 * Browsers always send `Origin` on cross-site POST/PUT/PATCH/DELETE and scripts cannot forge it.
 * A request without `Origin` and `Referer` is not from a browser page (curl, server-to-server) and
 * cannot ride a victim's cookie, so it passes.
 */
export const originGuard = (allowedOrigins: readonly string[]): RequestHandler => {
  const allowed = new Set(allowedOrigins);

  return (req, _res, next) => {
    if (allowed.size === 0 || SAFE_METHODS.has(req.method)) return next();

    const source = req.get('origin') ?? req.get('referer');
    if (!source) return next();
    const origin = originOf(source);
    if (origin && allowed.has(origin)) return next();

    return next(new ApiError(403, 'Cross-origin request blocked', 'CROSS_ORIGIN_BLOCKED'));
  };
};
