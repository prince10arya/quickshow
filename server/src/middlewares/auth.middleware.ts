import type { RequestHandler } from 'express';
import { verifyAccessToken } from '../modules/auth/auth.service.js';
import { ApiError } from '../utils/api-error.js';

const BEARER = 'Bearer ';

/** Attaches `req.user` from the JWT. Rejects when the token is missing or invalid. */
export const protect: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith(BEARER)) return next(ApiError.unauthorized('Authentication required'));
  try {
    req.user = verifyAccessToken(header.slice(BEARER.length));
    return next();
  } catch {
    return next(ApiError.unauthorized('Invalid or expired token'));
  }
};

/** Attaches `req.user` when a valid bearer token is present, and lets guests through. */
export const optionalProtect: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header) return next();
  if (!header.startsWith(BEARER)) return next(ApiError.unauthorized('Invalid authorization header'));
  try {
    req.user = verifyAccessToken(header.slice(BEARER.length));
    return next();
  } catch {
    return next(ApiError.unauthorized('Invalid or expired token'));
  }
};

const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== 'admin') return next(ApiError.forbidden('Admin access required'));
  return next();
};

/** Requires an admin. Includes `protect`. */
export const protectAdmin: RequestHandler[] = [protect, requireAdmin];
