import { createHash, randomUUID } from 'node:crypto';
import { logger } from '../../config/logger.js';
import { trace } from '../../config/agent-trace.js';
import { bookingSessionService } from '../booking-sessions/booking-session.service.js';
import type { TemporaryPreferenceInput } from '../booking-sessions/booking-session.service.js';
import type { BookingSlots } from '../booking-sessions/booking-session.types.js';
import { memoryRepository } from './memory.repository.js';
import {
  type ExtractedPreference,
  type MemoryWriterPort,
  type UserPreferenceRepositoryPort,
} from './memory.types.js';
import { buildIdempotencyKey, preferenceEventRepository } from './preference-event.repository.js';
import type { PreferenceEventRepositoryPort } from './preference-learning.types.js';
import {
  parsePreferenceAnswer,
  parsePreferenceSignals,
  type PreferenceKey,
  type PreferenceSignal,
} from './preference-signal.parser.js';
import { MEMORY_TEMPLATES, memoryContent, retireSupersededMemory } from './preference-memory.js';
import { isPreferenceKey } from './preference-validator.js';
import { userPreferenceRepository } from './user-preference.repository.js';

const NOISE_WORDS: ReadonlySet<string> = new Set([
  'ok',
  'okay',
  'thanks',
  'thank you',
  'yes',
  'no',
  'sure',
  'show me',
  'hi',
  'hello',
  'hey',
  'cool',
  'got it',
  'great',
]);

/** What the extractor needs from the booking session store (working memory). */
export interface SessionMemoryPort {
  getActiveSession(conversationId: string): Promise<{ id: string; slots?: BookingSlots } | null>;
  /** Optional: without it, a "remember it?" question is asked once and not tracked. */
  updateSession?(sessionId: string, updates: { slots: BookingSlots }): Promise<unknown>;
  recordTemporaryPreferences(sessionId: string, preferences: readonly TemporaryPreferenceInput[]): Promise<unknown>;
}

export interface ExtractParams {
  userId: string;
  conversationId?: string | null;
  messageId?: string | null;
  text: string;
}

export interface MemoryExtractorDeps {
  prefRepo?: UserPreferenceRepositoryPort;
  memRepo?: MemoryWriterPort;
  events?: PreferenceEventRepositoryPort;
  sessions?: SessionMemoryPort;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const shortUser = (userId: string): string => `user:${userId.slice(-6)}`;

export class MemoryExtractor {
  private readonly prefRepo: UserPreferenceRepositoryPort;
  private readonly memRepo: MemoryWriterPort;
  private readonly events: PreferenceEventRepositoryPort;
  private readonly sessions: SessionMemoryPort;

  constructor({
    prefRepo = userPreferenceRepository,
    memRepo = memoryRepository,
    events = preferenceEventRepository,
    sessions = bookingSessionService,
  }: MemoryExtractorDeps = {}) {
    this.prefRepo = prefRepo;
    this.memRepo = memRepo;
    this.events = events;
    this.sessions = sessions;
  }

  /** Whether a message is conversational filler that should never be stored. */
  isNoise(text: string | null | undefined): boolean {
    if (!text || typeof text !== 'string') return true;
    const clean = text.trim().toLowerCase().replace(/[!.?]/g, '');
    return clean.length < 3 || NOISE_WORDS.has(clean);
  }

  /**
   * Reads a user message and routes what it says:
   * - a clear long-term statement ("I always prefer…", "I don't like…") becomes a permanent preference (+ memory + event);
   * - a one-off request or override ("today", "for my friend") goes to the booking session only, never to permanent memory;
   * - an ambiguous "I like…" is dropped (and counted in the log) until the user confirms it.
   * Returns the permanent preferences that were stored. Session and event bookkeeping is best effort and never throws.
   */
  async extractAndPersist({ userId, conversationId, messageId, text }: ExtractParams): Promise<ExtractedPreference[]> {
    if (!userId || !text) return [];
    // "yes" and "no" are filler, unless they answer a pending "remember it?" question.
    if (this.isNoise(text) && parsePreferenceAnswer(text) === null) return [];

    logger.info(`[Server:Memory] memory_extraction_started | user: ${shortUser(userId)} | chars: ${text.length}`);

    const parsed = parsePreferenceSignals(text);
    const { ambiguous, retractions } = parsed;
    if (ambiguous.length > 0) {
      logger.info(`[Server:Memory] preference_ambiguous | user: ${shortUser(userId)} | count: ${ambiguous.length}`);
    }

    trace('Memory', 'signals_parsed', {
      text,
      signals: parsed.signals.map(({ key, value, polarity, scope, evidence }) => ({ key, value, polarity, scope, clause: evidence })),
      ambiguous: ambiguous.map(({ key, value, polarity }) => ({ key, value, polarity })),
      retractions: retractions.map(({ key, value }) => ({ key, value })),
      forOther: parsed.forOther,
    });

    const session = await this.activeSession(conversationId);
    const sessionId = session?.id ?? null;
    const signals = [...parsed.signals];

    // The user may be answering "remember that for good, or only for this booking?".
    const pending = session?.slots?.pendingPreference ?? null;
    const answer = pending ? parsePreferenceAnswer(text) : null;
    if (pending && answer && isPreferenceKey(pending.key)) {
      signals.push({ ...pending, key: pending.key, scope: answer, confidence: 1, evidence: 'answer to a clarification' });
    }
    const nextPending = answer ? null : pending ?? this.firstUnseenAmbiguity(ambiguous);
    const slotUpdate: BookingSlots = {};
    if (nextPending !== pending) slotUpdate.pendingPreference = nextPending;
    if (parsed.forOther && !session?.slots?.bookingForOther) slotUpdate.bookingForOther = true;
    if (sessionId && Object.keys(slotUpdate).length > 0) {
      trace('Memory', 'working_memory_slots', { sessionId, pending: pending ?? null, answer, update: slotUpdate });
      await this.updateSlots(sessionId, slotUpdate, userId);
    }

    if (signals.length === 0 && retractions.length === 0) return [];

    const eventSeed = messageId ?? (conversationId ? createHash('sha256').update(`${conversationId}|${text}`).digest('hex') : randomUUID());

    for (const retraction of retractions) await this.forget({ userId, sessionId, eventSeed, ...retraction });

    const extracted: ExtractedPreference[] = [];
    const temporary: TemporaryPreferenceInput[] = [];

    for (const signal of signals) {
      await this.recordEvent({ userId, sessionId, messageId, eventSeed, signal });

      if (signal.scope === 'session') {
        temporary.push({ key: signal.key, value: signal.value, polarity: signal.polarity });
        continue;
      }

      const pref: ExtractedPreference = {
        key: signal.key,
        value: signal.value,
        polarity: signal.polarity,
        source: 'explicit',
        confidence: 1.0,
      };
      await retireSupersededMemory(this.memRepo, this.prefRepo, userId, signal.key, signal.value).catch(() => undefined);
      await this.prefRepo.upsertPreference({ userId, ...pref });

      const template = MEMORY_TEMPLATES[signal.key];
      const opposite = signal.polarity === 'positive' ? 'negative' : 'positive';
      await this.memRepo.deleteByContent?.(userId, template.memoryType, memoryContent(signal, opposite));
      await this.memRepo.upsertByContent({
        userId,
        conversationId: conversationId ?? null,
        sourceMessageId: messageId ?? null,
        type: template.memoryType,
        content: memoryContent(signal),
        source: 'explicit',
        confidence: 1.0,
        importance: template.importance,
      });

      logger.info(
        `[Server:Memory] memory_created | user: ${shortUser(userId)} | key: ${pref.key} | val: ${pref.value} (${pref.source}, ${pref.polarity})`
      );
      trace('Memory', 'preference_saved', { ...pref, memory: memoryContent(signal) });
      extracted.push(pref);
    }

    if (temporary.length > 0) trace('Memory', 'temporary_preferences', { sessionId, saved: sessionId !== null, temporary });
    if (temporary.length > 0 && sessionId) {
      try {
        await this.sessions.recordTemporaryPreferences(sessionId, temporary);
      } catch (error) {
        logger.warn(`[Server:Memory] temporary_preferences_failed | user: ${shortUser(userId)} | ${errorMessage(error)}`);
      }
    }

    return extracted;
  }

  private async activeSession(conversationId: string | null | undefined) {
    if (!conversationId) return null;
    try {
      return await this.sessions.getActiveSession(conversationId);
    } catch (error) {
      logger.warn(`[Server:Memory] session_lookup_failed | conv: ${conversationId} | ${errorMessage(error)}`);
      return null;
    }
  }

  private firstUnseenAmbiguity(ambiguous: readonly { key: string; value: string; polarity: 'positive' | 'negative' }[]) {
    const first = ambiguous[0];
    return first ? { key: first.key, value: first.value, polarity: first.polarity } : null;
  }

  /** Working-memory notes: the question we are waiting on, and whether this booking is for someone else. */
  private async updateSlots(sessionId: string, slots: BookingSlots, userId: string): Promise<void> {
    try {
      await this.sessions.updateSession?.(sessionId, { slots });
    } catch (error) {
      logger.warn(`[Server:Memory] session_slots_failed | user: ${shortUser(userId)} | ${errorMessage(error)}`);
    }
  }

  /** Removes one saved value, its memory sentences, and leaves a zero-weight record that the user asked for it. */
  private async forget({
    userId,
    sessionId,
    eventSeed,
    key,
    value,
  }: {
    userId: string;
    sessionId: string | null;
    eventSeed: string;
    key: PreferenceKey;
    value: string;
  }): Promise<void> {
    const removed = (await this.prefRepo.deletePreferenceValue?.(userId, key, value)) ?? [];
    const template = MEMORY_TEMPLATES[key];
    for (const polarity of ['positive', 'negative'] as const) {
      await this.memRepo.deleteByContent?.(userId, template.memoryType, memoryContent({ key, value }, polarity));
    }
    logger.info(`[Server:Memory] preference_removed | user: ${shortUser(userId)} | key: ${key} | rows: ${removed.length}`);
    try {
      await this.events.record({
        userId,
        sessionId,
        eventType: 'preference_corrected',
        key,
        value,
        evidenceSource: 'explicit_permanent',
        scope: 'permanent',
        polarity: 'positive',
        baseWeight: 0,
        context: { action: 'removed', rows: removed.length },
        idempotencyKey: buildIdempotencyKey('forget', eventSeed, key, value),
      });
    } catch (error) {
      logger.warn(`[Server:Memory] preference_event_failed | user: ${shortUser(userId)} | key: ${key} | ${errorMessage(error)}`);
    }
  }

  /** Appends the episodic evidence for one signal. Best effort: learning must never break the turn. */
  private async recordEvent({
    userId,
    sessionId,
    messageId,
    eventSeed,
    signal,
  }: {
    userId: string;
    sessionId: string | null;
    messageId: string | null | undefined;
    eventSeed: string;
    signal: PreferenceSignal;
  }): Promise<void> {
    const permanent = signal.scope === 'permanent';
    try {
      await this.events.record({
        userId,
        sessionId,
        eventType: permanent ? 'preference_stated' : 'temporary_override',
        key: signal.key,
        value: signal.value,
        evidenceSource: permanent ? 'explicit_permanent' : 'temporary_preference',
        scope: signal.scope,
        polarity: signal.polarity,
        context: { messageId: messageId ?? null, clause: signal.evidence },
        idempotencyKey: buildIdempotencyKey('stated', eventSeed, signal.key, signal.value, signal.polarity, signal.scope),
      });
    } catch (error) {
      logger.warn(`[Server:Memory] preference_event_failed | user: ${shortUser(userId)} | key: ${signal.key} | ${errorMessage(error)}`);
    }
  }
}

export const memoryExtractor = new MemoryExtractor();
