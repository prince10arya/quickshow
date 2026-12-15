import { pgEnum } from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['user', 'admin']);

export const bookingStatusEnum = pgEnum('booking_status', [
  'PENDING',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'FAILED',
  'CANCELLED',
  'REFUND_PENDING',
  'REFUNDED',
]);

export const reservationStatusEnum = pgEnum('reservation_status', [
  'PENDING',
  'HELD',
  'CONFIRMED',
  'EXPIRED',
  'CANCELLED',
]);

export const messageRoleEnum = pgEnum('message_role', ['user', 'assistant']);

export const bookingSessionStatusEnum = pgEnum('booking_session_status', [
  'browsing',
  'movie_selected',
  'show_selected',
  'availability_checked',
  'seats_selected',
  'review',
  'confirmed',
  'cancelled',
  'expired',
]);

export const agentEventTypeEnum = pgEnum('agent_event_type', [
  'tool:start',
  'tool:success',
  'tool:error',
  'agent:status',
]);

export const agentEventStatusEnum = pgEnum('agent_event_status', [
  'pending',
  'running',
  'success',
  'error',
]);

export const memoryTypeEnum = pgEnum('memory_type', [
  'preference',
  'fact',
  'interest',
  'episode',
  'conversation_insight',
]);

export const dataSourceEnum = pgEnum('data_source', ['explicit', 'inferred', 'system']);
