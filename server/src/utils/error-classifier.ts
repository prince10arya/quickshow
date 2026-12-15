import { ApiError } from './api-error.js';
import type { ErrorCode } from './error-codes.js';

/**
 * Turns anything that was thrown into an ApiError with a semantic code.
 *
 * Order matters: errors we raised on purpose first, then errors from Express itself, then the database,
 * then external services and the network. Whatever is left is a bug: 500 with a generic message, logged in full.
 */

type ErrorLike = {
  name?: unknown;
  code?: unknown;
  type?: unknown;
  status?: unknown;
  statusCode?: unknown;
  expose?: unknown;
  constraint?: unknown;
  message?: unknown;
  cause?: unknown;
  errors?: unknown;
};

const MAX_DEPTH = 5;

/** The error and everything it wraps (`cause` chains, AggregateError members), breadth first. */
const chainOf = (error: unknown): ErrorLike[] => {
  const out: ErrorLike[] = [];
  const queue: Array<{ value: unknown; depth: number }> = [{ value: error, depth: 0 }];
  while (queue.length > 0) {
    const { value, depth } = queue.shift()!;
    if (!value || typeof value !== 'object' || out.includes(value as ErrorLike)) continue;
    const item = value as ErrorLike;
    out.push(item);
    if (depth >= MAX_DEPTH) continue;
    if (item.cause) queue.push({ value: item.cause, depth: depth + 1 });
    if (Array.isArray(item.errors)) for (const inner of item.errors) queue.push({ value: inner, depth: depth + 1 });
  }
  return out;
};

const of = (code: ErrorCode, cause: unknown, extra: { message?: string; retryAfterSeconds?: number } = {}) =>
  ApiError.of(code, { cause, ...extra });

// ── Express / body-parser (http-errors) ─────────────────────────────────────

/** Body-parser errors carry `type`; http-errors carry `expose`. Only these statuses describe OUR request. */
const fromHttpError = (error: ErrorLike, original: unknown): ApiError | undefined => {
  switch (error.type) {
    case 'entity.parse.failed':
      return of('MALFORMED_JSON', original);
    case 'entity.too.large':
      return of('PAYLOAD_TOO_LARGE', original);
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return of('UNSUPPORTED_MEDIA_TYPE', original);
    case 'request.aborted':
      return of('REQUEST_ABORTED', original);
  }
  const status = typeof error.status === 'number' ? error.status : error.statusCode;
  if (typeof error.expose === 'boolean' && typeof status === 'number' && status >= 400 && status < 500) {
    const message = error.expose && typeof error.message === 'string' ? error.message : undefined;
    return new ApiError(status, message ?? 'The request is invalid.', 'BAD_REQUEST', null, { cause: original });
  }
  return undefined;
};

// ── Postgres ────────────────────────────────────────────────────────────────

const SQLSTATE = /^[0-9A-Z]{5}$/;

/** Unique constraints whose violation means a specific, known race (the service checks first, the DB decides). */
const UNIQUE_CONSTRAINTS: Readonly<Record<string, ErrorCode>> = {
  users_email_uq: 'EMAIL_TAKEN',
  show_seats_show_id_seat_id_pk: 'SEAT_ALREADY_BOOKED',
};

const fromPostgres = (error: ErrorLike, original: unknown): ApiError | undefined => {
  const state = error.code;
  if (typeof state !== 'string' || !SQLSTATE.test(state)) return undefined;

  switch (state) {
    case '23505': {
      const constraint = typeof error.constraint === 'string' ? UNIQUE_CONSTRAINTS[error.constraint] : undefined;
      return of(constraint ?? 'DUPLICATE_KEY', original);
    }
    case '23503':
      return of('FOREIGN_KEY_VIOLATION', original);
    case '23P01':
      return of('CONFLICT', original);
    case '22P02':
      return of('INVALID_ID', original);
    case '22001':
      return of('VALUE_TOO_LONG', original);
    case '22003':
      return of('NUMBER_OUT_OF_RANGE', original);
    case '22007':
    case '22008':
      return of('INVALID_DATE', original);
    case '23514':
    case '23502':
      return of('DB_VALIDATION_ERROR', original);
    case '40001': // serialization_failure
    case '40P01': // deadlock_detected
    case '55P03': // lock_not_available
      return of('CONCURRENT_UPDATE', original);
    case '57014': // query_canceled (statement_timeout)
      return of('DATABASE_TIMEOUT', original, { retryAfterSeconds: 5 });
  }
  // 08xxx connection exception, 53xxx insufficient resources (e.g. too many connections), 57P0x admin shutdown.
  if (state.startsWith('08') || state.startsWith('53') || /^57P0[1-4]$/.test(state)) {
    return of('DATABASE_UNAVAILABLE', original, { retryAfterSeconds: 5 });
  }
  return undefined; // 42xxx and friends: a bug in our SQL
};

/** node-postgres pool errors that carry no SQLSTATE. */
const PG_POOL_FAILURE = /timeout exceeded when trying to connect|Connection terminated|connection error|Client was closed/i;

// ── Payments (Stripe) ───────────────────────────────────────────────────────

const fromStripe = (error: ErrorLike, original: unknown): ApiError | undefined => {
  if (typeof error.type !== 'string' || !error.type.startsWith('Stripe')) return undefined;
  switch (error.type) {
    case 'StripeCardError':
      // Stripe's card messages are written for customers ("Your card was declined.").
      return of('PAYMENT_DECLINED', original, { message: typeof error.message === 'string' ? error.message : undefined });
    case 'StripeRateLimitError':
      return of('UPSTREAM_RATE_LIMITED', original, { retryAfterSeconds: 5 });
    case 'StripeConnectionError':
      return of('PAYMENTS_UNAVAILABLE', original, { retryAfterSeconds: 5 });
    default:
      return of('PAYMENT_PROVIDER_ERROR', original);
  }
};

// ── Network and other upstream services ─────────────────────────────────────

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

const TIMEOUT_NAMES = new Set(['TimeoutError', 'AbortError', 'APIConnectionTimeoutError']);

const fromUpstream = (error: ErrorLike, original: unknown): ApiError | undefined => {
  if (typeof error.name === 'string' && TIMEOUT_NAMES.has(error.name)) {
    return of('UPSTREAM_TIMEOUT', original, { retryAfterSeconds: 5 });
  }
  if (error.name === 'APIConnectionError') return of('SERVICE_UNAVAILABLE', original, { retryAfterSeconds: 5 });

  // An SDK error that carries the HTTP status of ANOTHER service (LLM provider, IMDb...). Its 401 or 404 is not
  // our client's 401 or 404, so it never passes through as is.
  const status = typeof error.status === 'number' ? error.status : error.statusCode;
  if (typeof status === 'number' && status >= 400 && error.expose === undefined) {
    if (status === 429) return of('UPSTREAM_RATE_LIMITED', original, { retryAfterSeconds: 10 });
    if (status === 408 || status === 504) return of('UPSTREAM_TIMEOUT', original, { retryAfterSeconds: 5 });
    return of('UPSTREAM_ERROR', original);
  }
  return undefined;
};

// ── Entry point ─────────────────────────────────────────────────────────────

export const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;

  const chain = chainOf(error);
  // A wrapped ApiError (e.g. inside a library's error) keeps its meaning.
  const wrapped = chain.find((item) => item instanceof ApiError);
  if (wrapped) return wrapped as unknown as ApiError;

  const head = chain[0];
  if (head) {
    const http = fromHttpError(head, error);
    if (http) return http;
  }

  for (const item of chain) {
    const mapped = fromPostgres(item, error);
    if (mapped) return mapped;
  }
  for (const item of chain) {
    if (typeof item.message === 'string' && PG_POOL_FAILURE.test(item.message)) {
      return of('DATABASE_UNAVAILABLE', error, { retryAfterSeconds: 5 });
    }
  }
  for (const item of chain) {
    const mapped = fromStripe(item, error);
    if (mapped) return mapped;
  }
  for (const item of chain) {
    if (typeof item.code === 'string' && NETWORK_CODES.has(item.code)) {
      return of('SERVICE_UNAVAILABLE', error, { retryAfterSeconds: 5 });
    }
  }
  if (head) {
    const upstream = fromUpstream(head, error);
    if (upstream) return upstream;
  }

  return ApiError.internal(error);
};
