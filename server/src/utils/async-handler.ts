import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Wraps an async controller so rejected promises reach the global error middleware. */
export const asyncHandler =
  <Req extends Request = Request>(
    handler: (req: Req, res: Response, next: NextFunction) => Promise<unknown>
  ): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req as Req, res, next)).catch(next);
  };
