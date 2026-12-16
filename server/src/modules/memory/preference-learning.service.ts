/**
 * The only writer of inferred preferences (the "preference learning coordinator").
 *
 * - `learnFromBooking`: a confirmed booking becomes evidence events (idempotent), then affected scores are recalculated.
 * - `recalculate`: rebuilds every inferred score for a user from the stored events, with time decay and the activation policy.
 *   Safe to run any number of times: the result depends only on the events and the clock.
 * Explicit preferences are never changed here, and the agent never calls this directly.
 */
import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import { bookingSessionRepository } from '../booking-sessions/booking-session.repository.js';
import { decideActivation, scoreEvidence, type ActivationDecision, type ScorableEvent } from './preference-confidence.js';
import { canonicalGenre, classifyBooking } from './evidence-classifier.js';
import { learningFactsRepository } from './learning-facts.repository.js';
import { learningSettingsRepository } from './learning-settings.repository.js';
import { buildIdempotencyKey, preferenceEventRepository } from './preference-event.repository.js';
import { loadLearningConfig } from './preference-learning.config.js';
import type { PreferenceEvent, PreferenceLearningConfig } from './preference-learning.types.js';
import { isPreferenceKey, validatePreference } from './preference-validator.js';
import { recommendationEventRepository } from './recommendation-event.repository.js';
import { MULTI_VALUED_PREFERENCE_KEYS, userPreferenceRepository } from './user-preference.repository.js';
import type { UserPreference } from './memory.types.js';

/** Events that describe what the user said or corrected, not behaviour. They are never scored. */
const NON_BEHAVIOURAL: ReadonlySet<PreferenceEvent['eventType']> = new Set(['preference_stated', 'preference_corrected', 'temporary_override']);

const EVENT_LIMIT = 1000;

const shortUser = (userId: string) => `user:${userId.slice(-6)}`;
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export interface LearnedPreference {
  key: string;
  value: string;
  previousConfidence: number | null;
  confidence: number;
  status: ActivationDecision['status'];
  band: ActivationDecision['band'];
  blockers: readonly string[];
}

export interface BookingLearningResult {
  recorded: number;
  skipped: string | null;
  preferences: LearnedPreference[];
}

interface Deps {
  config?: () => Promise<PreferenceLearningConfig>;
  now?: () => Date;
}

export class PreferenceLearningService {
  private readonly loadConfig: () => Promise<PreferenceLearningConfig>;
  private readonly now: () => Date;

  constructor({ config = () => loadLearningConfig(), now = () => new Date() }: Deps = {}) {
    this.loadConfig = config;
    this.now = now;
  }

  /**
   * Learns from a booking that was confirmed. Records one event per preference (a repeat adds nothing), marks the seat
   * suggestion it answered, and recalculates. @throws on storage failure: callers decide whether that matters.
   */
  async learnFromBooking(bookingId: string): Promise<BookingLearningResult> {
    const facts = await learningFactsRepository.findBookingFacts(bookingId);
    if (!facts) return { recorded: 0, skipped: 'booking_not_found', preferences: [] };

    const settings = await learningSettingsRepository.get(facts.userId);
    if (!settings.implicitLearning) return { recorded: 0, skipped: 'implicit_learning_disabled', preferences: [] };
    if (settings.evidenceClearedAt && facts.confirmedAt <= settings.evidenceClearedAt) {
      return { recorded: 0, skipped: 'before_history_cleared', preferences: [] };
    }

    const session = await bookingSessionRepository.findLatestForShow(facts.userId, facts.showId);
    const pending = await recommendationEventRepository.findLatestPendingSeat(facts.userId, facts.showId);
    const recommendedSeats = pending?.recommendedOptions[0];

    const evidence = classifyBooking({
      facts,
      sessionId: session?.id ?? pending?.sessionId ?? null,
      forOther: session?.slots.bookingForOther === true,
      recommendation:
        pending && Array.isArray(recommendedSeats)
          ? { id: pending.id, recommendedSeats: recommendedSeats.filter((s): s is string => typeof s === 'string') }
          : null,
    });
    if (evidence.skipped) return { recorded: 0, skipped: evidence.skipped, preferences: [] };

    let recorded = 0;
    for (const event of evidence.events) {
      const { created } = await preferenceEventRepository.record(event);
      if (created) recorded += 1;
    }
    if (evidence.resolution && pending) {
      await recommendationEventRepository.resolve(pending.id, facts.userId, {
        selectedOption: [...evidence.resolution.selectedSeats],
        selectionOrigin: evidence.resolution.outcome === 'accepted' ? 'agent_recommendation' : 'user',
        outcome: evidence.resolution.outcome,
        bookingId: facts.bookingId,
      });
    }

    const preferences = recorded > 0 ? await this.recalculate(facts.userId) : [];
    return { recorded, skipped: null, preferences };
  }

  /**
   * Browsing a genre is weak evidence (weight 0.1, never an independent observation). One event per conversation, genre and
   * day, so repeating the same search adds nothing. Not recalculated here: the nightly run picks it up.
   */
  async recordGenreSearch(userId: string, conversationId: string, genre: string): Promise<boolean> {
    const value = canonicalGenre(genre);
    if (!value || !(await learningSettingsRepository.get(userId)).implicitLearning) return false;
    const day = this.now().toISOString().slice(0, 10);
    const { created } = await preferenceEventRepository.record({
      userId,
      eventType: 'search_activity',
      key: 'preferred_genre',
      value,
      evidenceSource: 'search_behavior',
      scope: 'permanent',
      polarity: 'positive',
      context: { conversationId },
      idempotencyKey: buildIdempotencyKey('search', userId, conversationId, value, day),
    });
    return created;
  }

  /** Rebuilds all inferred preferences of a user from their events. Serialised per user. */
  async recalculate(userId: string): Promise<LearnedPreference[]> {
    const started = Date.now();
    const config = await this.loadConfig();
    const now = this.now();

    const learned = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`preference-learning:${userId}`}))`);
      return this.recalculateIn(tx, userId, config, now);
    });

    logger.info(
      `[Server:Memory] preference_recalculated | ${shortUser(userId)} | config: v${config.version ?? 'default'} | values: ${learned.length} | ms: ${Date.now() - started}`
    );
    return learned;
  }

  private async recalculateIn(tx: DbExecutor, userId: string, config: PreferenceLearningConfig, now: Date): Promise<LearnedPreference[]> {
    const [events, existing] = await Promise.all([
      preferenceEventRepository.listByUser(userId, { limit: EVENT_LIMIT }, tx),
      userPreferenceRepository.getUserPreferences(userId, { includeAll: true }, tx),
    ]);

    // Learning switched off: nothing is scored, so every inferred row falls back to inactive below. The evidence is kept.
    const enabled = (await learningSettingsRepository.get(userId, tx)).implicitLearning;
    const groups = enabled ? this.groupScorable(events) : this.groupScorable([]);
    const explicit = existing.filter((p) => p.source === 'explicit' && p.status === 'active');
    const previous = new Map(existing.filter((p) => p.source === 'inferred').map((p) => [`${p.key}|${String(p.value)}`, p]));

    const decided = [...groups].map(([id, { key, value, events: group }]) => {
      const score = scoreEvidence(group, config, now);
      const decision = decideActivation(score, config, {
        explicitConflict: this.conflictsWithExplicit(key, value, explicit),
        validContext: this.isValid(key, value),
      });
      return { id, key, value, score, decision: { ...decision, blockers: [...decision.blockers] } };
    });

    // A single-valued key has one applied value: the most confident one. The rest wait as candidates.
    for (const key of new Set(decided.map((d) => d.key))) {
      if (MULTI_VALUED_PREFERENCE_KEYS.has(key)) continue;
      const active = decided.filter((d) => d.key === key && d.decision.status === 'active').sort((a, b) => b.score.confidence - a.score.confidence);
      for (const loser of active.slice(1)) {
        loser.decision.status = 'candidate';
        loser.decision.blockers = [...loser.decision.blockers, 'outranked_by_other_value'];
      }
    }

    const learned: LearnedPreference[] = [];
    for (const { id, key, value, score, decision } of decided) {
      await userPreferenceRepository.applyLearning(
        userId,
        key,
        value,
        {
          confidence: score.confidence,
          status: decision.status,
          positiveEvidence: score.positive,
          negativeEvidence: score.negative,
          independentCount: score.independentCount,
          lastObservedAt: score.lastObservedAt,
        },
        tx
      );
      const before = previous.get(id);
      learned.push({ key, value, previousConfidence: before?.confidence ?? null, confidence: score.confidence, status: decision.status, band: decision.band, blockers: decision.blockers });
      logger.info(
        `[Server:Memory] preference_decision | ${shortUser(userId)} | key: ${key} | prev: ${before ? before.confidence.toFixed(3) : 'none'} | now: ${score.confidence.toFixed(3)} | independent: ${score.independentCount} | band: ${decision.band} | status: ${decision.status}${decision.blockers.length ? ` | blocked: ${decision.blockers.join(',')}` : ''} | config: v${config.version ?? 'default'}`
      );
    }

    // An inferred row whose evidence is gone (for example the user removed it) must not keep applying.
    for (const [id, row] of previous) {
      if (groups.has(id) || (row.status !== 'active' && row.status !== 'candidate')) continue;
      await userPreferenceRepository.applyLearning(
        userId,
        row.key,
        String(row.value),
        { confidence: 0.5, status: 'inactive', positiveEvidence: 0, negativeEvidence: 0, independentCount: 0, lastObservedAt: null },
        tx
      );
    }
    return learned;
  }

  /** Scorable events grouped by (key, value), without anything the user has removed since. */
  private groupScorable(events: readonly PreferenceEvent[]) {
    const removedAt = new Map<string, number>();
    for (const e of events) {
      if (e.eventType === 'preference_corrected' && e.context.action === 'removed') {
        const id = `${e.key}|${String(e.value)}`;
        removedAt.set(id, Math.max(removedAt.get(id) ?? 0, e.occurredAt.getTime()));
      }
    }

    const groups = new Map<string, { key: string; value: string; events: ScorableEvent[] }>();
    for (const e of events) {
      if (NON_BEHAVIOURAL.has(e.eventType) || e.scope !== 'permanent' || e.baseWeight <= 0 || typeof e.value !== 'string') continue;
      const id = `${e.key}|${e.value}`;
      if (e.occurredAt.getTime() <= (removedAt.get(id) ?? 0)) continue;
      const group = groups.get(id) ?? { key: e.key, value: e.value, events: [] };
      group.events.push(e);
      groups.set(id, group);
    }
    return groups;
  }

  private conflictsWithExplicit(key: string, value: string, explicit: readonly UserPreference[]): boolean {
    return explicit.some((p) => {
      if (p.key !== key) return false;
      if (p.polarity === 'negative') return p.value === value;
      return !MULTI_VALUED_PREFERENCE_KEYS.has(key) && p.value !== value;
    });
  }

  private isValid(key: string, value: string): boolean {
    if (!isPreferenceKey(key)) return false;
    try {
      validatePreference(key, value);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Safety net for lost live learning: learns from confirmed bookings of the last days that have no evidence. Idempotent.
   * One failure never stops the rest.
   */
  async reconcile(sinceDays = 3): Promise<{ checked: number; learned: number; failed: number }> {
    const ids = await learningFactsRepository.listUnlearnedConfirmed(sinceDays);
    let learned = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        if ((await this.learnFromBooking(id)).recorded > 0) learned += 1;
      } catch (error) {
        failed += 1;
        logger.warn(`[Server:Memory] booking_reconcile_failed | booking: ${id} | ${errorMessage(error)}`);
      }
    }
    if (ids.length > 0) logger.info(`[Server:Memory] booking_reconcile | checked: ${ids.length} | learned: ${learned} | failed: ${failed}`);
    return { checked: ids.length, learned, failed };
  }

  /** Recalculates everyone with an inferred preference, so decay takes effect without new bookings. One failure never stops the rest. */
  async recalculateAll(): Promise<{ users: number; failed: number }> {
    const users = await userPreferenceRepository.listUsersWithInferred();
    let failed = 0;
    for (const userId of users) {
      try {
        await this.recalculate(userId);
      } catch (error) {
        failed += 1;
        logger.warn(`[Server:Memory] preference_recalculation_failed | ${shortUser(userId)} | ${errorMessage(error)}`);
      }
    }
    return { users: users.length, failed };
  }
}

export const preferenceLearningService = new PreferenceLearningService();
