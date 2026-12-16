import { z } from 'zod';
import type {
  evidenceSourceEnum,
  preferenceEventTypeEnum,
  preferencePolarityEnum,
  preferenceScopeEnum,
  preferenceStatusEnum,
  recommendationKindEnum,
  recommendationOutcomeEnum,
  selectionOriginEnum,
} from '../../db/schema/enums.schema.js';

/** Mirrors the Postgres enums so the compiler fails when a schema value and its constant drift apart. */
export type PreferencePolarity = (typeof preferencePolarityEnum.enumValues)[number];
export type PreferenceStatus = (typeof preferenceStatusEnum.enumValues)[number];
export type PreferenceScope = (typeof preferenceScopeEnum.enumValues)[number];
export type EvidenceSource = (typeof evidenceSourceEnum.enumValues)[number];
export type PreferenceEventType = (typeof preferenceEventTypeEnum.enumValues)[number];
export type RecommendationKind = (typeof recommendationKindEnum.enumValues)[number];
export type SelectionOrigin = (typeof selectionOriginEnum.enumValues)[number];
export type RecommendationOutcome = (typeof recommendationOutcomeEnum.enumValues)[number];

export const PREFERENCE_POLARITIES = ['positive', 'negative'] as const satisfies readonly PreferencePolarity[];
export const PREFERENCE_STATUSES = ['candidate', 'active', 'rejected', 'inactive'] as const satisfies readonly PreferenceStatus[];
export const PREFERENCE_SCOPES = ['session', 'permanent'] as const satisfies readonly PreferenceScope[];

export const EVIDENCE_SOURCES = [
  'explicit_permanent',
  'independent_selection',
  'recommendation_modified',
  'explicit_rejection',
  'recommendation_accepted',
  'search_behavior',
  'system_selection',
  'temporary_preference',
  'booking_for_other',
] as const satisfies readonly EvidenceSource[];

export const PREFERENCE_EVENT_TYPES = [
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
] as const satisfies readonly PreferenceEventType[];

export const RECOMMENDATION_KINDS = ['movie', 'show', 'seat'] as const satisfies readonly RecommendationKind[];
export const SELECTION_ORIGINS = ['user', 'agent_recommendation', 'system'] as const satisfies readonly SelectionOrigin[];
export const RECOMMENDATION_OUTCOMES = [
  'pending',
  'accepted',
  'modified',
  'rejected',
  'ignored',
] as const satisfies readonly RecommendationOutcome[];

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)])
);
const jsonObjectSchema = z.record(z.string(), jsonValueSchema);

// --- learning configuration ---------------------------------------------------------------

const weightSchema = z.number().min(0).max(1);

export const evidenceWeightsSchema = z.object(
  Object.fromEntries(EVIDENCE_SOURCES.map((source) => [source, weightSchema])) as Record<EvidenceSource, typeof weightSchema>
);
export type EvidenceWeights = z.infer<typeof evidenceWeightsSchema>;

export const confidenceThresholdsSchema = z
  .object({
    /** At or above this a preference is eligible for activation. */
    activate: z.number().min(0).max(1),
    /** At or above this (and below `activate`) it is a candidate. */
    candidate: z.number().min(0).max(1),
    /** At or above this there is some evidence but not enough to apply. Below it: never applied as a default. */
    insufficient: z.number().min(0).max(1),
    priorAlpha: z.number().positive(),
    priorBeta: z.number().positive(),
  })
  .refine((t) => t.activate >= t.candidate && t.candidate >= t.insufficient, {
    message: 'thresholds must satisfy activate >= candidate >= insufficient',
  });
export type ConfidenceThresholds = z.infer<typeof confidenceThresholdsSchema>;

export const learningConfigSchema = z.object({
  evidenceWeights: evidenceWeightsSchema,
  confidenceThresholds: confidenceThresholdsSchema,
  minIndependentObservations: z.number().int().min(0),
  minEffectiveWeight: z.number().min(0),
  halfLifeDays: z.number().positive(),
});

export interface PreferenceLearningConfig extends z.infer<typeof learningConfigSchema> {
  /** `null` when the built-in defaults are in use (no active row in the database). */
  version: number | null;
}

// --- preference events (episodic memory) --------------------------------------------------

export interface PreferenceEvent {
  id: string;
  userId: string;
  sessionId: string | null;
  bookingId: string | null;
  recommendationId: string | null;
  eventType: PreferenceEventType;
  key: string;
  value: JsonValue;
  evidenceSource: EvidenceSource;
  scope: PreferenceScope;
  polarity: PreferencePolarity;
  baseWeight: number;
  context: Record<string, unknown>;
  idempotencyKey: string;
  occurredAt: Date;
  createdAt: Date;
}

export const recordPreferenceEventSchema = z.object({
  userId: z.string().min(1),
  sessionId: z.string().min(1).nullish(),
  bookingId: z.string().min(1).nullish(),
  recommendationId: z.string().min(1).nullish(),
  eventType: z.enum(PREFERENCE_EVENT_TYPES),
  key: z.string().min(1),
  value: jsonValueSchema,
  evidenceSource: z.enum(EVIDENCE_SOURCES),
  scope: z.enum(PREFERENCE_SCOPES),
  polarity: z.enum(PREFERENCE_POLARITIES).default('positive'),
  /** Defaults to the built-in weight of the evidence source. */
  baseWeight: weightSchema.optional(),
  context: jsonObjectSchema.default({}),
  idempotencyKey: z.string().min(1),
  occurredAt: z.date().optional(),
});
export type RecordPreferenceEventInput = z.input<typeof recordPreferenceEventSchema>;

export interface RecordPreferenceEventResult {
  event: PreferenceEvent;
  /** `false` when an event with the same idempotency key already existed (nothing was written). */
  created: boolean;
}

export interface PreferenceEventRepositoryPort {
  record(input: RecordPreferenceEventInput): Promise<RecordPreferenceEventResult>;
}

// --- recommendation events (exposure log) -------------------------------------------------

export interface RecommendationEvent {
  id: string;
  userId: string;
  sessionId: string | null;
  bookingId: string | null;
  kind: RecommendationKind;
  availableAlternatives: JsonValue[];
  displayedAlternatives: JsonValue[];
  recommendedOptions: JsonValue[];
  selectedOption: JsonValue | null;
  selectionOrigin: SelectionOrigin | null;
  outcome: RecommendationOutcome;
  policyVersion: string;
  context: Record<string, unknown>;
  createdAt: Date;
  resolvedAt: Date | null;
}

export const recordRecommendationSchema = z.object({
  /** Callers may mint the id up front so it can travel with the widget before the row is written. */
  id: z.string().min(1).optional(),
  userId: z.string().min(1),
  sessionId: z.string().min(1).nullish(),
  kind: z.enum(RECOMMENDATION_KINDS),
  availableAlternatives: z.array(jsonValueSchema).default([]),
  /** In display order. */
  displayedAlternatives: z.array(jsonValueSchema).default([]),
  recommendedOptions: z.array(jsonValueSchema).default([]),
  policyVersion: z.string().min(1).default('v1'),
  context: jsonObjectSchema.default({}),
});
export type RecordRecommendationInput = z.input<typeof recordRecommendationSchema>;

export const resolveRecommendationSchema = z.object({
  selectedOption: jsonValueSchema.nullable(),
  selectionOrigin: z.enum(SELECTION_ORIGINS),
  outcome: z.enum(['accepted', 'modified', 'rejected', 'ignored']),
  bookingId: z.string().min(1).nullish(),
});
export type ResolveRecommendationInput = z.input<typeof resolveRecommendationSchema>;

export interface RecommendationEventRepositoryPort {
  record(input: RecordRecommendationInput): Promise<RecommendationEvent>;
}
