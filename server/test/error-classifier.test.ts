import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError } from '../src/utils/api-error.js';
import { toApiError } from '../src/utils/error-classifier.js';
import { ERROR_CATALOG, isErrorCode } from '../src/utils/error-codes.js';

const pgError = (code: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(`pg ${code}`), { code, ...extra });

/** Drizzle wraps the driver error: "Failed query: ..." with the pg error as `cause`. */
const drizzleWrapped = (cause: unknown) => new Error('Failed query: insert into secrets values ($1)\nparams: hunter2', { cause });

const classify = (error: unknown) => {
  const apiError = toApiError(error);
  return { status: apiError.statusCode, code: apiError.code, message: apiError.message, operational: apiError.isOperational };
};

describe('ApiError.of', () => {
  it('takes status and default message from the catalog', () => {
    const error = ApiError.of('SHOW_NOT_FOUND');
    assert.equal(error.statusCode, 404);
    assert.equal(error.code, 'SHOW_NOT_FOUND');
    assert.equal(error.message, 'Show not found');
    assert.equal(error.isOperational, true);
  });

  it('accepts a custom message, details, cause and Retry-After', () => {
    const cause = new Error('root');
    const error = ApiError.of('VALIDATION_FAILED', {
      message: 'Bad seat',
      details: [{ field: 'seat', message: 'taken' }],
      cause,
      retryAfterSeconds: 3,
    });
    assert.equal(error.message, 'Bad seat');
    assert.deepEqual(error.details, [{ field: 'seat', message: 'taken' }]);
    assert.equal(error.cause, cause);
    assert.equal(error.retryAfterSeconds, 3);
  });

  it('every catalog entry has an HTTP error status and a message', () => {
    for (const [code, entry] of Object.entries(ERROR_CATALOG)) {
      assert.ok(entry.status >= 400 && entry.status < 600, code);
      assert.ok(entry.message.length > 0, code);
      assert.ok(isErrorCode(code));
    }
    assert.equal(isErrorCode('NOPE'), false);
  });
});

describe('toApiError: errors raised on purpose', () => {
  it('returns an ApiError unchanged', () => {
    const error = ApiError.of('SEAT_ALREADY_BOOKED');
    assert.equal(toApiError(error), error);
  });

  it('finds an ApiError wrapped as the cause of another error', () => {
    const inner = ApiError.of('EMAIL_TAKEN');
    assert.equal(toApiError(new Error('wrapper', { cause: inner })), inner);
  });
});

describe('toApiError: Express / body-parser', () => {
  it('malformed JSON -> 400 MALFORMED_JSON', () => {
    const error = Object.assign(new SyntaxError('Unexpected token } in JSON'), { type: 'entity.parse.failed', status: 400, expose: true });
    assert.deepEqual(classify(error), { status: 400, code: 'MALFORMED_JSON', message: 'The request body is not valid JSON.', operational: true });
  });

  it('body too large -> 413 PAYLOAD_TOO_LARGE', () => {
    const error = Object.assign(new Error('request entity too large'), { type: 'entity.too.large', status: 413, expose: true });
    assert.equal(classify(error).code, 'PAYLOAD_TOO_LARGE');
    assert.equal(classify(error).status, 413);
  });

  it('unsupported charset -> 415', () => {
    const error = Object.assign(new Error('unsupported charset'), { type: 'charset.unsupported', status: 415, expose: true });
    assert.equal(classify(error).status, 415);
  });
});

describe('toApiError: Postgres', () => {
  const cases: Array<[string, number, string]> = [
    ['23505', 409, 'DUPLICATE_KEY'],
    ['23503', 409, 'FOREIGN_KEY_VIOLATION'],
    ['22P02', 400, 'INVALID_ID'],
    ['22001', 400, 'VALUE_TOO_LONG'],
    ['22003', 400, 'NUMBER_OUT_OF_RANGE'],
    ['22007', 400, 'INVALID_DATE'],
    ['23514', 400, 'DB_VALIDATION_ERROR'],
    ['23502', 400, 'DB_VALIDATION_ERROR'],
    ['40001', 409, 'CONCURRENT_UPDATE'],
    ['40P01', 409, 'CONCURRENT_UPDATE'],
    ['57014', 503, 'DATABASE_TIMEOUT'],
    ['08006', 503, 'DATABASE_UNAVAILABLE'],
    ['53300', 503, 'DATABASE_UNAVAILABLE'],
    ['57P01', 503, 'DATABASE_UNAVAILABLE'],
  ];
  for (const [state, status, code] of cases) {
    it(`${state} -> ${status} ${code}, also when wrapped by Drizzle`, () => {
      assert.equal(classify(pgError(state)).code, code);
      const wrapped = classify(drizzleWrapped(pgError(state)));
      assert.equal(wrapped.status, status);
      assert.equal(wrapped.code, code);
      assert.doesNotMatch(wrapped.message, /hunter2|Failed query/);
    });
  }

  it('a known unique constraint maps to its domain code', () => {
    assert.equal(classify(pgError('23505', { constraint: 'users_email_uq' })).code, 'EMAIL_TAKEN');
    assert.equal(classify(pgError('23505', { constraint: 'show_seats_show_id_seat_id_pk' })).code, 'SEAT_ALREADY_BOOKED');
  });

  it('a SQL bug (42xxx) is a 500 that hides the query', () => {
    const result = classify(drizzleWrapped(pgError('42703')));
    assert.equal(result.status, 500);
    assert.equal(result.code, 'INTERNAL_ERROR');
    assert.equal(result.operational, false);
    assert.doesNotMatch(result.message, /hunter2|Failed query/);
  });

  it('pool connection failures without SQLSTATE -> 503 DATABASE_UNAVAILABLE', () => {
    assert.equal(classify(new Error('timeout exceeded when trying to connect')).code, 'DATABASE_UNAVAILABLE');
    assert.equal(classify(drizzleWrapped(new Error('Connection terminated unexpectedly'))).code, 'DATABASE_UNAVAILABLE');
  });
});

describe('toApiError: network and upstream services', () => {
  it('a refused connection anywhere in the chain -> 503 SERVICE_UNAVAILABLE with Retry-After', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
    const apiError = toApiError(new TypeError('fetch failed', { cause: refused }));
    assert.equal(apiError.statusCode, 503);
    assert.equal(apiError.code, 'SERVICE_UNAVAILABLE');
    assert.equal(apiError.retryAfterSeconds, 5);
    assert.doesNotMatch(apiError.message, /127\.0\.0\.1/);
  });

  it('AggregateError of refused connections (dual-stack connect) -> 503', () => {
    const inner = Object.assign(new Error('connect ECONNREFUSED ::1:5432'), { code: 'ECONNREFUSED' });
    assert.equal(classify(new AggregateError([inner], 'all failed')).status, 503);
  });

  it('timeouts -> 504 UPSTREAM_TIMEOUT', () => {
    assert.equal(classify(Object.assign(new Error('aborted'), { name: 'AbortError' })).code, 'UPSTREAM_TIMEOUT');
    assert.equal(classify(Object.assign(new Error('t'), { name: 'APIConnectionTimeoutError' })).status, 504);
  });

  it("another service's 401 is NOT passed to our client as 401", () => {
    const providerAuth = Object.assign(new Error('Incorrect API key provided: sk-...'), { status: 401, name: 'AuthenticationError' });
    const result = classify(providerAuth);
    assert.equal(result.status, 502);
    assert.equal(result.code, 'UPSTREAM_ERROR');
    assert.doesNotMatch(result.message, /sk-|API key/);
  });

  it('provider rate limit -> 503 UPSTREAM_RATE_LIMITED', () => {
    assert.equal(classify(Object.assign(new Error('rate'), { status: 429, name: 'RateLimitError' })).code, 'UPSTREAM_RATE_LIMITED');
  });

  it('Stripe: card declined is shown to the user, others are generic', () => {
    const declined = Object.assign(new Error('Your card was declined.'), { type: 'StripeCardError', statusCode: 402 });
    assert.deepEqual(classify(declined), { status: 402, code: 'PAYMENT_DECLINED', message: 'Your card was declined.', operational: true });
    const invalid = Object.assign(new Error('No such price: price_123'), { type: 'StripeInvalidRequestError', statusCode: 400 });
    assert.equal(classify(invalid).code, 'PAYMENT_PROVIDER_ERROR');
    assert.equal(classify(invalid).status, 502);
    assert.equal(classify(Object.assign(new Error('x'), { type: 'StripeConnectionError' })).code, 'PAYMENTS_UNAVAILABLE');
  });
});

describe('toApiError: bugs', () => {
  it('a plain Error is a non-operational 500 with a generic message', () => {
    const result = classify(new TypeError("Cannot read properties of undefined (reading 'id')"));
    assert.equal(result.status, 500);
    assert.equal(result.operational, false);
    assert.equal(result.message, ERROR_CATALOG.INTERNAL_ERROR.message);
  });

  it('a thrown non-Error value is a 500 too', () => {
    assert.equal(classify('boom').status, 500);
    assert.equal(classify(undefined).status, 500);
    assert.equal(classify(null).status, 500);
  });

  it('keeps the original error as cause for the log', () => {
    const original = new Error('internal detail');
    assert.equal(toApiError(original).cause, original);
  });
});
