import type { Request, RequestHandler } from 'express';
import { z, type ZodType } from 'zod';
import { ApiError, type ApiErrorDetail } from '../utils/api-error.js';

export interface RouteSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

type Output<S extends ZodType | undefined> = S extends ZodType ? z.output<S> : undefined;

/** The parsed (coerced, trimmed, defaulted) request parts for a given set of route schemas. */
export type Validated<S extends RouteSchemas> = {
  body: Output<S['body']>;
  params: Output<S['params']>;
  query: Output<S['query']>;
};

const LOCATIONS = ['body', 'params', 'query'] as const;

/**
 * Validates body, params and query with Zod before the controller runs.
 * On success the parsed values are available through `getValidated(req)`.
 * On failure it forwards an `ApiError` (400) listing every problem.
 */
export const validate = (schemas: RouteSchemas): RequestHandler => {
  return (req, _res, next) => {
    const parsed: Record<string, unknown> = {};
    const problems: ApiErrorDetail[] = [];

    for (const location of LOCATIONS) {
      const schema = schemas[location];
      if (!schema) continue;
      const result = schema.safeParse(req[location] ?? {});
      if (result.success) {
        parsed[location] = result.data;
      } else {
        for (const issue of result.error.issues) {
          problems.push({ field: issue.path.join('.') || location, message: issue.message, location });
        }
      }
    }

    if (problems.length > 0) return next(ApiError.of('VALIDATION_FAILED', { details: problems }));

    req.validated = parsed;
    return next();
  };
};

/**
 * Typed read of what `validate` stored on the request.
 * Pass the same schemas object the route used: `getValidated<typeof schemas>(req)`.
 */
export const getValidated = <S extends RouteSchemas>(req: Request): Validated<S> =>
  (req.validated ?? {}) as Validated<S>;
