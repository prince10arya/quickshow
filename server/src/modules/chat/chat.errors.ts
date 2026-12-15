import { ApiError } from '../../utils/api-error.js';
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

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : '');

/**
 * Error shape of POST /api/chat/messages: `ApiError`s pass through; anything else coming out of the agent becomes
 * 429 (budget), 503 (assistant not configured) or 502 (upstream failure), as before.
 */
export const toChatApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;
  const label = labelOf(error);
  const status = label === BUDGET_EXCEEDED_CODE ? 429 : label === ASSISTANT_UNAVAILABLE_CODE ? 503 : 502;
  return new ApiError(status, messageOf(error) || 'Chat service encountered an error.', label ?? 'CHAT_ERROR');
};

/**
 * The SSE `error` event for a failed turn. Only errors the application raised on purpose (ApiError / labelled errors)
 * expose their message; anything else (database or provider internals) is replaced by a generic text.
 */
export const toStreamErrorEvent = (error: unknown): StreamErrorEvent => {
  const label = labelOf(error);
  if (error instanceof ApiError || label) {
    return { type: 'error', code: label ?? 'CHAT_STREAM_ERROR', message: messageOf(error) || GENERIC_STREAM_MESSAGE };
  }
  return { type: 'error', code: 'CHAT_STREAM_ERROR', message: GENERIC_STREAM_MESSAGE };
};
