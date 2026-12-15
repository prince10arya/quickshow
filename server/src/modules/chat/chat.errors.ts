import { ApiError } from '../../utils/api-error.js';
import { toApiError } from '../../utils/error-classifier.js';
import { BUDGET_EXCEEDED_CODE } from './budget/budget.service.js';
import { ASSISTANT_UNAVAILABLE_CODE } from './agent/agent.factory.js';
import type { StreamErrorEvent } from './chat.types.js';

const LABEL_CODE = /^[A-Z][A-Z_]+$/;
const GENERIC_STREAM_MESSAGE = 'The assistant encountered an issue processing your request.';

/** A machine readable label (`BUDGET_EXCEEDED`...) when the error carries one; SQLSTATEs and numbers are not labels. */
const labelOf = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && LABEL_CODE.test(code) ? code : null;
};

const messageOf = (error: unknown): string | undefined =>
  error instanceof Error && error.message ? error.message : undefined;

/**
 * Error shape of POST /api/chat/messages.
 * - ApiErrors pass through.
 * - Labelled agent failures keep their meaning: budget -> 429, assistant not configured -> 503.
 * - Dependency outages keep their semantic code (database unavailable, provider rate limit, timeout...).
 * - A database rule broken inside a chat turn (duplicate key, bad id...) is our bug, not the user's: 500.
 * - Anything else came out of the LLM call: 502 with a generic message. The raw text is only logged.
 */
export const toChatApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;
  const label = labelOf(error);
  if (label === BUDGET_EXCEEDED_CODE) return ApiError.of('BUDGET_EXCEEDED', { message: messageOf(error), cause: error });
  if (label === ASSISTANT_UNAVAILABLE_CODE) {
    return ApiError.of('ASSISTANT_UNAVAILABLE', { message: messageOf(error), cause: error });
  }
  const classified = toApiError(error);
  if (classified.isOperational && classified.statusCode >= 500) return classified;
  if (classified.isOperational) return ApiError.internal(error);
  return ApiError.of('ASSISTANT_UPSTREAM_ERROR', { cause: error });
};

/**
 * The SSE `error` event for a failed turn. Only errors the application raised on purpose (ApiError / labelled errors)
 * or dependency outages expose a message; anything else is replaced by a generic text.
 */
export const toStreamErrorEvent = (error: unknown): StreamErrorEvent => {
  const label = labelOf(error);
  if (error instanceof ApiError || label) {
    return { type: 'error', code: label ?? 'CHAT_STREAM_ERROR', message: messageOf(error) ?? GENERIC_STREAM_MESSAGE };
  }
  // Only outages mean something to a chat user ("database unavailable, try again"); anything else stays generic.
  const classified = toApiError(error);
  if (classified.isOperational && classified.statusCode >= 500) {
    return { type: 'error', code: classified.code, message: classified.message };
  }
  return { type: 'error', code: 'CHAT_STREAM_ERROR', message: GENERIC_STREAM_MESSAGE };
};
