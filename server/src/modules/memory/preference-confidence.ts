/**
 * Pure scoring for implicit preferences: weighted Beta score with time decay, and the activation policy.
 *
 *   decay            = 0.5 ^ (ageInDays / halfLifeDays)
 *   effectiveWeight  = baseWeight * decay
 *   confidence       = (alpha + positive) / (alpha + beta + positive + negative)
 *
 * The score is a preference strength, not a calibrated probability. Nothing here reads or writes storage.
 */
import type { PreferenceLearningConfig, PreferenceEvent, PreferenceStatus } from './preference-learning.types.js';

const DAY_MS = 86_400_000;

/** Sources that come from the user's own choice. Accepting an agent suggestion or searching never counts as independent. */
const INDEPENDENT_SOURCES: ReadonlySet<PreferenceEvent['evidenceSource']> = new Set([
  'independent_selection',
  'recommendation_modified',
  'explicit_rejection',
]);

export type ScorableEvent = Pick<
  PreferenceEvent,
  'baseWeight' | 'polarity' | 'occurredAt' | 'evidenceSource' | 'sessionId' | 'bookingId' | 'idempotencyKey'
>;

export type ScoringConfig = Pick<
  PreferenceLearningConfig,
  'confidenceThresholds' | 'halfLifeDays' | 'minIndependentObservations' | 'minEffectiveWeight'
>;

export interface EvidenceScore {
  /** Sum of decayed positive weights. */
  positive: number;
  negative: number;
  confidence: number;
  /** Distinct booking sessions with a positive observation that came from the user's own choice. */
  independentCount: number;
  lastObservedAt: Date | null;
}

export const decayFactor = (ageDays: number, halfLifeDays: number): number => 0.5 ** (Math.max(0, ageDays) / halfLifeDays);

/** One decision can leave several events (accepting a suggestion, then paying). It counts once per polarity: its strongest. */
const decisionOf = (event: ScorableEvent): string => event.sessionId ?? event.bookingId ?? event.idempotencyKey;

export const scoreEvidence = (events: readonly ScorableEvent[], config: ScoringConfig, now: Date): EvidenceScore => {
  const { priorAlpha, priorBeta } = config.confidenceThresholds;
  const strongest = new Map<string, { weight: number; event: ScorableEvent }>();

  for (const event of events) {
    const ageDays = (now.getTime() - event.occurredAt.getTime()) / DAY_MS;
    const weight = event.baseWeight * decayFactor(ageDays, config.halfLifeDays);
    const slot = `${decisionOf(event)}|${event.polarity}`;
    const current = strongest.get(slot);
    if (!current || weight > current.weight) strongest.set(slot, { weight, event });
  }

  let positive = 0;
  let negative = 0;
  let lastObservedAt: Date | null = null;
  const independent = new Set<string>();
  for (const { weight, event } of strongest.values()) {
    if (event.polarity === 'positive') {
      positive += weight;
      if (weight > 0 && INDEPENDENT_SOURCES.has(event.evidenceSource)) independent.add(decisionOf(event));
    } else {
      negative += weight;
    }
    if (weight > 0 && (!lastObservedAt || event.occurredAt > lastObservedAt)) lastObservedAt = event.occurredAt;
  }

  return {
    positive,
    negative,
    confidence: (priorAlpha + positive) / (priorAlpha + priorBeta + positive + negative),
    independentCount: independent.size,
    lastObservedAt,
  };
};

export type ConfidenceBand = 'eligible' | 'candidate' | 'insufficient' | 'none';

export interface ActivationContext {
  /** An explicit preference for this key already says otherwise (for example another value of a single-valued key). */
  explicitConflict: boolean;
  /** The key and value are ones the system understands. */
  validContext: boolean;
}

export interface ActivationDecision {
  band: ConfidenceBand;
  /** What to store: `active` is applied by default, `candidate` is remembered but not applied, `inactive` is neither. */
  status: Extract<PreferenceStatus, 'active' | 'candidate' | 'inactive'>;
  /** Why an eligible preference was held back. Empty when nothing blocks it. */
  blockers: readonly string[];
}

export const decideActivation = (score: EvidenceScore, config: ScoringConfig, context: ActivationContext): ActivationDecision => {
  const { activate, candidate, insufficient } = config.confidenceThresholds;
  const band: ConfidenceBand =
    score.confidence >= activate ? 'eligible' : score.confidence >= candidate ? 'candidate' : score.confidence >= insufficient ? 'insufficient' : 'none';

  if (band === 'none' || band === 'insufficient') return { band, status: 'inactive', blockers: [] };
  if (band === 'candidate') return { band, status: 'candidate', blockers: [] };

  const blockers: string[] = [];
  if (score.independentCount < config.minIndependentObservations) blockers.push('too_few_independent_observations');
  if (score.positive < config.minEffectiveWeight) blockers.push('too_little_effective_evidence');
  if (context.explicitConflict) blockers.push('explicit_preference_conflicts');
  if (!context.validContext) blockers.push('invalid_context');
  return { band, status: blockers.length === 0 ? 'active' : 'candidate', blockers };
};
