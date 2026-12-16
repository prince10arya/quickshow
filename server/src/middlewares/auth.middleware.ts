import type { RequestHandler } from 'express';
import { tokenService } from '../modules/auth/token.service.js';
import { ApiError } from '../utils/api-error.js';

const BEARER = /^Bearer\s+(\S+)$/i;

/** Verifies `Authorization: Bearer <jwt>` and attaches `req.user`. A missing or bad token leaves `req.user` unset. */
const attachUser: RequestHandler = (req, _res, next) => {
  const token = BEARER.exec(req.get('authorization') ?? '')?.[1];
  const user = token ? tokenService.verify(token) : null;
  if (user) req.user = user;
  next();
};

/** Requires a valid Bearer token and attaches `req.user`. */
export const protect: RequestHandler = (req, res, next) =>
  attachUser(req, res, (error?: unknown) => {
    if (error) return next(error);
    return req.user ? next() : next(ApiError.of('UNAUTHORIZED'));
  });

/** Attaches `req.user` when a valid token is present, and lets guests (and expired tokens) through. */
export const optionalProtect: RequestHandler = attachUser;

const requireAdmin: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== 'admin') return next(ApiError.of('ADMIN_REQUIRED'));
  return next();
};

/** Requires an admin. Includes `protect`. */
export const protectAdmin: RequestHandler[] = [protect, requireAdmin];
