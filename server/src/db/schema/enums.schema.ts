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

export const preferencePolarityEnum = pgEnum('preference_polarity', ['positive', 'negative']);

export const preferenceStatusEnum = pgEnum('preference_status', ['candidate', 'active', 'rejected', 'inactive']);

export const preferenceScopeEnum = pgEnum('preference_scope', ['session', 'permanent']);

/** Where a piece of preference evidence came from. Each source carries its own weight (see learning config). */
export const evidenceSourceEnum = pgEnum('evidence_source', [
  'explicit_permanent',
  'independent_selection',
  'recommendation_modified',
  'explicit_rejection',
  'recommendation_accepted',
  'search_behavior',
  'system_selection',
  'temporary_preference',
  'booking_for_other',
]);

export const preferenceEventTypeEnum = pgEnum('preference_event_type', [
  'booking_completed',
  'booking_failed',
  'booking_cancelled',
  'user_selection',
  'recommendation_accepted',
  'recommendation_rejected',
  'preference_stated',
  'preference_corrected',
  'temporary_override',
  'search_activity',
]);

export const recommendationKindEnum = pgEnum('recommendation_kind', ['movie', 'show', 'seat']);

export const selectionOriginEnum = pgEnum('selection_origin', ['user', 'agent_recommendation', 'system']);

export const recommendationOutcomeEnum = pgEnum('recommendation_outcome', [
  'pending',
  'accepted',
  'modified',
  'rejected',
  'ignored',
]);
