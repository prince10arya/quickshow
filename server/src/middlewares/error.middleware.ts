import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/api-error.js';
import { toApiError } from '../utils/error-classifier.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(ApiError.of('ROUTE_NOT_FOUND', { message: `Cannot ${req.method} ${req.originalUrl}` }));
};

/** Message, code and the cause chain of an error, for the log. Stack only for bugs. */
const describe = (error: unknown, withStack: boolean): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  let current: unknown = error;
  const causes: string[] = [];
  for (let depth = 0; current && depth < 5; depth += 1) {
    const item = current as { name?: string; message?: string; code?: unknown };
    causes.push(`${item.name ?? 'Error'}${item.code ? `[${String(item.code)}]` : ''}: ${item.message ?? String(current)}`);
    current = (current as { cause?: unknown }).cause;
  }
  out.causes = causes;
  if (withStack) out.stack = (error as Error | undefined)?.stack;
  return out;
};

const logContext = (req: Request, apiError: ApiError) => ({
  requestId: req.id,
  method: req.method,
  url: req.originalUrl,
  userId: req.user?.sub,
  status: apiError.statusCode,
  code: apiError.code,
});

export const globalErrorHandler: ErrorRequestHandler = (error, req, res, next) => {
  const apiError = toApiError(error);

  if (!apiError.isOperational) {
    // A bug: everything we know goes to the log, nothing internal goes to the client.
    logger.error('UNEXPECTED SERVER ERROR', { ...logContext(req, apiError), ...describe(error, true) });
  } else if (apiError.statusCode >= 500) {
    // A dependency failed (database, payments, LLM...): worth a warning, not a stack trace.
    logger.warn(`[${apiError.code}] ${apiError.message}`, { ...logContext(req, apiError), ...describe(apiError.cause, false) });
  }

  // Streaming responses (SSE) have already sent their headers: let Express close the connection.
  if (res.headersSent) return next(error);

  if (apiError.retryAfterSeconds) res.setHeader('Retry-After', String(apiError.retryAfterSeconds));

  res.status(apiError.statusCode).json({
    success: false,
    message: apiError.message,
    code: apiError.code,
    ...(apiError.details ? { errors: apiError.details } : {}),
    ...(req.id ? { requestId: req.id } : {}),
    ...(env.NODE_ENV === 'development' && !apiError.isOperational
      ? { stack: (error as Error | undefined)?.stack }
      : {}),
  });
};
