import type { Request, RequestHandler, Response } from 'express';
import { logger } from '../../config/logger.js';
import { idempotencyService } from './idempotency.service.js';

const readKey = (req: Request): string | null => {
  const header = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key'];
  const raw = Array.isArray(header) ? header[0] : header;
  const key = raw?.trim();
  return key ? key : null;
};

/**
 * Handles `Idempotency-Key` headers on mutation routes.
 * Without a key the request proceeds untouched. With one, a repeat of the same request replays the
 * stored response, and the same key with a different payload is rejected. Keys are scoped per
 * user (when authenticated) so one user can never replay another user's response.
 */
export const idempotencyMiddleware: RequestHandler = async (req, res, next) => {
  const clientKey = readKey(req);
  if (!clientKey) return next();

  const key = req.user ? `${req.user.sub}:${clientKey}` : clientKey;
  const requestHash = idempotencyService.hashRequest(req.method, req.originalUrl || req.path, req.body);
  const acquisition = await idempotencyService.acquire(key, requestHash);

  switch (acquisition.status) {
    case 'CACHED':
      res.setHeader('X-Cache-Lookup', 'HIT-IDEMPOTENT');
      res.status(acquisition.record.responseStatus ?? 200).json(acquisition.record.responseBody);
      return;
    case 'IN_PROGRESS':
      res.status(409).json({
        success: false,
        code: 'IDEMPOTENCY_IN_PROGRESS',
        message: 'A request with this Idempotency-Key is currently being processed. Please retry shortly.',
      });
      return;
    case 'HASH_MISMATCH':
      res.status(422).json({
        success: false,
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Idempotency-Key was already used with a different request payload or endpoint.',
      });
      return;
    case 'NEW':
      break;
  }

  recordResponse(res, key);
  next();
};

/** Wraps `res.json` so the outcome is stored (2xx) or the key released (anything else) before replying. */
const recordResponse = (res: Response, key: string): void => {
  const originalJson = res.json.bind(res);

  res.json = ((body: unknown) => {
    const code = res.statusCode || 200;
    const settle =
      code >= 200 && code < 300 ? idempotencyService.complete(key, code, body) : idempotencyService.abort(key);
    settle
      .catch((error: unknown) =>
        logger.error('[idempotency] could not persist the outcome', error instanceof Error ? error.message : error)
      )
      .finally(() => originalJson(body));
    return res;
  }) as Response['json'];
};
