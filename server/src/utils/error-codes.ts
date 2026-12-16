/**
 * Every error the API returns on purpose. The code is the contract: it fixes the HTTP status and a
 * default, user-safe message, so a throw site only names what went wrong (`ApiError.of('SHOW_NOT_FOUND')`)
 * and can never pair a code with the wrong status.
 */
export const ERROR_CATALOG = {
  // 400: the request itself is wrong
  BAD_REQUEST: { status: 400, message: 'The request is invalid.' },
  VALIDATION_FAILED: { status: 400, message: 'Validation failed' },
  MALFORMED_JSON: { status: 400, message: 'The request body is not valid JSON.' },
  INVALID_ID: { status: 400, message: 'Invalid identifier or value format.' },
  INVALID_SHOW_TIME: { status: 400, message: 'Invalid show date or time.' },
  SHOW_BEFORE_RELEASE: { status: 400, message: 'Showtimes cannot be added before the movie release date.' },
  VALUE_TOO_LONG: { status: 400, message: 'A value is longer than allowed.' },
  NUMBER_OUT_OF_RANGE: { status: 400, message: 'A number is outside the allowed range.' },
  INVALID_DATE: { status: 400, message: 'A date or time value is invalid.' },
  DB_VALIDATION_ERROR: { status: 400, message: 'The data breaks a validation rule.' },
  SEAT_LIMIT_EXCEEDED: { status: 400, message: 'Too many seats selected for one booking.' },
  REQUEST_ABORTED: { status: 400, message: 'The request was aborted by the client.' },

  // 401 / 402 / 403
  UNAUTHORIZED: { status: 401, message: 'Authentication required' },
  INVALID_CREDENTIALS: { status: 401, message: 'Invalid credentials' },
  PAYMENT_DECLINED: { status: 402, message: 'The payment was declined.' },
  FORBIDDEN: { status: 403, message: 'You do not have permission to do this.' },
  ADMIN_REQUIRED: { status: 403, message: 'Admin access required' },
  CROSS_ORIGIN_BLOCKED: { status: 403, message: 'Cross-origin request blocked' },
  DUMMY_PAYMENTS_DISABLED: { status: 403, message: 'Dummy payments are disabled.' },

  // 404
  NOT_FOUND: { status: 404, message: 'Resource not found' },
  ROUTE_NOT_FOUND: { status: 404, message: 'Route not found' },
  USER_NOT_FOUND: { status: 404, message: 'User not found' },
  MOVIE_NOT_FOUND: { status: 404, message: 'Movie not found' },
  SHOW_NOT_FOUND: { status: 404, message: 'Show not found' },
  BOOKING_NOT_FOUND: { status: 404, message: 'Booking not found' },
  RESERVATION_NOT_FOUND: { status: 404, message: 'Reservation not found' },
  CONVERSATION_NOT_FOUND: { status: 404, message: 'Conversation not found' },
  BOOKING_SESSION_NOT_FOUND: { status: 404, message: 'Booking session not found' },

  // 409: the request is fine but clashes with the current state
  CONFLICT: { status: 409, message: 'The request conflicts with the current state.' },
  EMAIL_TAKEN: { status: 409, message: 'Email already registered' },
  DUPLICATE_KEY: { status: 409, message: 'Duplicate value. Please use another value.' },
  FOREIGN_KEY_VIOLATION: { status: 409, message: 'Referenced record does not exist or is still in use.' },
  SEAT_ALREADY_BOOKED: { status: 409, message: 'One or more of these seats were already booked by someone else.' },
  SEAT_UNAVAILABLE: { status: 409, message: 'One or more of these seats are held by someone else.' },
  INVALID_STATE_TRANSITION: { status: 409, message: 'This action is not allowed in the current state.' },
  RESERVATION_NOT_HELD: { status: 409, message: 'Reservation is no longer held' },
  RESERVATION_MISMATCH: { status: 409, message: 'The reservation does not match this booking. Please select seats again.' },
  BOOKING_SESSION_CONFLICT: { status: 409, message: 'The booking session was changed by another request.' },
  CONCURRENT_UPDATE: { status: 409, message: 'The data was changed by another request. Please retry.' },
  IDEMPOTENCY_IN_PROGRESS: {
    status: 409,
    message: 'A request with this Idempotency-Key is currently being processed. Please retry shortly.',
  },

  // 410 / 413 / 415 / 422 / 429
  RESERVATION_EXPIRED: { status: 410, message: 'Reservation hold has expired or is invalid. Please select seats again.' },
  PAYLOAD_TOO_LARGE: { status: 413, message: 'The request body is too large.' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: 'Unsupported request body encoding.' },
  IDEMPOTENCY_CONFLICT: {
    status: 422,
    message: 'Idempotency-Key was already used with a different request payload or endpoint.',
  },
  TOO_MANY_REQUESTS: { status: 429, message: 'Too many requests, please slow down' },
  BUDGET_EXCEEDED: { status: 429, message: 'The assistant has reached its monthly usage limit.' },

  // 500: a bug on our side. The message never carries internals.
  INTERNAL_ERROR: { status: 500, message: 'Something went wrong on our side. Please try again later.' },

  // 502 / 503 / 504: a dependency failed, not the request
  UPSTREAM_ERROR: { status: 502, message: 'An external service returned an error.' },
  PAYMENT_PROVIDER_ERROR: { status: 502, message: 'The payment provider returned an error.' },
  PROVIDER_ERROR: { status: 502, message: 'Movie provider request failed' },
  PROVIDER_BAD_DATA: { status: 502, message: 'Movie provider returned an unexpected response' },
  ASSISTANT_UPSTREAM_ERROR: { status: 502, message: 'The assistant failed to respond. Please try again.' },
  SERVICE_UNAVAILABLE: {
    status: 503,
    message: 'A required service is temporarily unavailable. Please try again shortly.',
  },
  DATABASE_UNAVAILABLE: { status: 503, message: 'The database is temporarily unavailable. Please try again shortly.' },
  DATABASE_TIMEOUT: { status: 503, message: 'The database took too long to respond. Please try again.' },
  UPSTREAM_RATE_LIMITED: { status: 503, message: 'An external service is busy. Please try again shortly.' },
  PAYMENTS_UNAVAILABLE: { status: 503, message: 'Payments are not available right now.' },
  MOVIE_PROVIDER_UNAVAILABLE: { status: 503, message: 'Movie provider is not configured' },
  ASSISTANT_UNAVAILABLE: { status: 503, message: 'The booking assistant is not available right now.' },
  AGENT_TOOLS_UNAVAILABLE: { status: 503, message: 'The booking assistant tools are unavailable right now.' },
  UPSTREAM_TIMEOUT: { status: 504, message: 'An external service took too long to respond.' },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERROR_CATALOG;

/** Codes whose status is `S`, e.g. `CodeWithStatus<404>` is every not-found code. */
export type CodeWithStatus<S extends number> = {
  [C in ErrorCode]: (typeof ERROR_CATALOG)[C]['status'] extends S ? C : never;
}[ErrorCode];

export const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(ERROR_CATALOG, value);
