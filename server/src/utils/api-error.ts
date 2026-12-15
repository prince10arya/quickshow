import { ERROR_CATALOG, type CodeWithStatus, type ErrorCode } from './error-codes.js';

export interface ApiErrorDetail {
  field?: string;
  message: string;
  location?: string;
  [key: string]: unknown;
}

export interface ApiErrorOptions {
  /** The error that caused this one. Logged, never sent to the client. */
  cause?: unknown;
  /** Sent as the `Retry-After` header (seconds) for errors worth retrying. */
  retryAfterSeconds?: number;
  /**
   * False for failures nobody threw on purpose (bugs, unknown library errors). Those are logged in full and
   * answered with a generic message.
   */
  isOperational?: boolean;
}

export interface OfOptions extends ApiErrorOptions {
  /** Overrides the catalog's default message. Must be safe to show to the user. */
  message?: string;
  details?: ApiErrorDetail[] | null;
}

/**
 * The only error type services and repositories should throw on purpose.
 * The global error middleware turns it into the HTTP response.
 *
 * Prefer `ApiError.of('SEAT_ALREADY_BOOKED')`: the code says what went wrong and fixes the status.
 */
export class ApiError extends Error {
  public readonly status: 'fail' | 'error';
  public readonly isOperational: boolean;
  public readonly retryAfterSeconds: number | undefined;

  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string = 'INTERNAL_ERROR',
    public readonly details: ApiErrorDetail[] | null = null,
    options: ApiErrorOptions = {}
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ApiError';
    this.status = statusCode >= 400 && statusCode < 500 ? 'fail' : 'error';
    this.isOperational = options.isOperational ?? true;
    this.retryAfterSeconds = options.retryAfterSeconds;
    Error.captureStackTrace?.(this, this.constructor);
  }

  /** Semantic constructor: the code from the catalog decides the status and the default message. */
  static of(code: ErrorCode, options: OfOptions = {}): ApiError {
    const entry = ERROR_CATALOG[code];
    return new ApiError(entry.status, options.message ?? entry.message, code, options.details ?? null, options);
  }

  static badRequest(message?: string, details: ApiErrorDetail[] | null = null, code: CodeWithStatus<400> = 'BAD_REQUEST') {
    return ApiError.of(code, { message, details });
  }
  static unauthorized(message?: string, code: CodeWithStatus<401> = 'UNAUTHORIZED') {
    return ApiError.of(code, { message });
  }
  static forbidden(message?: string, code: CodeWithStatus<403> = 'FORBIDDEN') {
    return ApiError.of(code, { message });
  }
  static notFound(message?: string, code: CodeWithStatus<404> = 'NOT_FOUND') {
    return ApiError.of(code, { message });
  }
  static conflict(message?: string, code: CodeWithStatus<409> = 'CONFLICT') {
    return ApiError.of(code, { message });
  }
  static tooManyRequests(message?: string, code: CodeWithStatus<429> = 'TOO_MANY_REQUESTS') {
    return ApiError.of(code, { message });
  }
  static serviceUnavailable(message?: string, code: CodeWithStatus<503> = 'SERVICE_UNAVAILABLE', options: ApiErrorOptions = {}) {
    return ApiError.of(code, { message, retryAfterSeconds: 5, ...options });
  }
  static badGateway(message?: string, code: CodeWithStatus<502> = 'UPSTREAM_ERROR', options: ApiErrorOptions = {}) {
    return ApiError.of(code, { message, ...options });
  }
  /** A bug. The message is replaced by a generic one in the response. */
  static internal(cause?: unknown) {
    return ApiError.of('INTERNAL_ERROR', { cause, isOperational: false });
  }
}

export const isApiError = (value: unknown): value is ApiError => value instanceof ApiError;
