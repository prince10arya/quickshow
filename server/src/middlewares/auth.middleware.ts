import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { SESSION_COOKIE, sessionCookieOptions } from '../modules/auth/auth-cookie.js';
import { sessionsService } from '../modules/auth/sessions.service.js';
import { ApiError } from '../utils/api-error.js';
import { asyncHandler } from '../utils/async-handler.js';

/** Reads the session cookie and attaches `req.user`. Returns false when there is no valid session. */
const attachSession: RequestHandler = asyncHandler(async (req, res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string' || token === '') return next();

  const session = await sessionsService.authenticate(token);
  if (!session) return next();

  req.user = session.user;
  if (session.renewed) {
    // Sliding expiry: give the browser a fresh maxAge so the cookie does not expire before the session.
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(env.NODE_ENV, session.expiresAt.getTime() - Date.now()));
  }
  return next();
});

/** Requires a valid session cookie and attaches `req.user`. */
export const protect: RequestHandler = (req, res, next) =>
  attachSession(req, res, (error?: unknown) => {
    if (error) return next(error);
    return req.user ? next() : next(ApiError.unauthorized('Authentication required'));
  });

/** Attaches `req.user` when a valid session cookie is present, and lets guests through. */
export const optionalProtect: RequestHandler = attachSession;

const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== 'admin') return next(ApiError.forbidden('Admin access required'));
  return next();
};

/** Requires an admin. Includes `protect`. */
export const protectAdmin: RequestHandler[] = [protect, requireAdmin];
