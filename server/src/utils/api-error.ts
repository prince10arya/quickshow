export interface ApiErrorDetail {
  field?: string;
  message: string;
  location?: string;
  [key: string]: unknown;
}

/**
 * The only error type services and repositories should throw on purpose.
 * The global error middleware turns it into the HTTP response.
 */
export class ApiError extends Error {
  public readonly status: 'fail' | 'error';
  public readonly isOperational = true;

  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string = 'INTERNAL_ERROR',
    public readonly details: ApiErrorDetail[] | null = null
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = statusCode >= 400 && statusCode < 500 ? 'fail' : 'error';
    Error.captureStackTrace?.(this, this.constructor);
  }

  static badRequest(message = 'Bad request', details: ApiErrorDetail[] | null = null) {
    return new ApiError(400, message, 'BAD_REQUEST', details);
  }
  static unauthorized(message = 'Unauthorized access') {
    return new ApiError(401, message, 'UNAUTHORIZED');
  }
  static forbidden(message = 'Forbidden access') {
    return new ApiError(403, message, 'FORBIDDEN');
  }
  static notFound(message = 'Resource not found') {
    return new ApiError(404, message, 'NOT_FOUND');
  }
  static conflict(message = 'Resource conflict') {
    return new ApiError(409, message, 'CONFLICT');
  }
  static tooManyRequests(message = 'Too many requests, please slow down') {
    return new ApiError(429, message, 'RATE_LIMIT_EXCEEDED');
  }
  static serviceUnavailable(message = 'Service temporarily unavailable') {
    return new ApiError(503, message, 'SERVICE_UNAVAILABLE');
  }
}

export const isApiError = (value: unknown): value is ApiError => value instanceof ApiError;
