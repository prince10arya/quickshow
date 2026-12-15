import type { ErrorRequestHandler, RequestHandler } from 'express';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/api-error.js';

interface PgErrorLike {
  code?: string;
  constraint?: string;
  detail?: string;
}

/** Drizzle wraps driver errors in `cause`; plain `pg` errors carry the SQLSTATE directly. */
const findPgError = (error: unknown): PgErrorLike | undefined => {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current; depth += 1) {
    const code = (current as PgErrorLike).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return current as PgErrorLike;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
};

const fromPostgres = (pg: PgErrorLike): ApiError | undefined => {
  switch (pg.code) {
    case '23505':
      return new ApiError(409, 'Duplicate value. Please use another value.', 'DUPLICATE_KEY');
    case '23503':
      return new ApiError(409, 'Referenced record does not exist or is still in use.', 'FOREIGN_KEY_VIOLATION');
    case '22P02':
      return new ApiError(400, 'Invalid identifier or value format.', 'INVALID_ID');
    case '23514':
    case '23502':
      return new ApiError(400, 'Database validation failed.', 'DB_VALIDATION_ERROR');
    default:
      return undefined;
  }
};

const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;

  const name = (error as { name?: string } | null)?.name;
  if (name === 'JsonWebTokenError') return new ApiError(401, 'Invalid authentication token', 'INVALID_TOKEN');
  if (name === 'TokenExpiredError') return new ApiError(401, 'Authentication token has expired', 'TOKEN_EXPIRED');

  const pg = findPgError(error);
  const mapped = pg && fromPostgres(pg);
  if (mapped) return mapped;

  const candidate = error as { statusCode?: number; status?: number; message?: string; code?: string };
  const statusCode = candidate.statusCode ?? (typeof candidate.status === 'number' ? candidate.status : 500);
  const unexpected = new ApiError(
    statusCode,
    candidate.message || 'Internal Server Error',
    typeof candidate.code === 'string' ? candidate.code : 'INTERNAL_ERROR'
  );
  return Object.defineProperty(unexpected, 'isOperational', { value: statusCode < 500 });
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new ApiError(404, `Cannot ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
};

export const globalErrorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const apiError = toApiError(error);

  if (!apiError.isOperational) {
    logger.error('UNEXPECTED SERVER ERROR:', error);
  }

  res.status(apiError.statusCode).json({
    success: false,
    message: apiError.message,
    code: apiError.code,
    ...(apiError.details ? { errors: apiError.details } : {}),
    ...(env.NODE_ENV === 'development' && !apiError.isOperational
      ? { stack: (error as Error | undefined)?.stack }
      : {}),
  });
};
