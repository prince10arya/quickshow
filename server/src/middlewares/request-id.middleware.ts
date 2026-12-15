import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

const SAFE_ID = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * Gives every request an id, echoed in the `X-Request-Id` response header and in every error body.
 * A user who reports "something went wrong" can quote it, and it finds the matching server log line.
 * An incoming id from a proxy or load balancer is kept when it is safe to log.
 */
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  req.id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
};
