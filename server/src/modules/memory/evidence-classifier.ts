/**
 * Pure evidence classification: turns one confirmed booking into preference evidence.
 *
 * Rules (plan sections 4.3 and 5):
 * - Only a CONFIRMED booking teaches anything. A failed, expired or cancelled one is never positive evidence.
 * - A booking for someone else is recorded with weight 0 so it stays explainable, but it never counts.
 * - Seats the user took straight from our suggestion count as acceptance (low weight). Changed seats count as a modification.
 * - A booking is one decision: acceptance and the booking itself leave one event per preference, never two.
 * - Seats that were unavailable say nothing, so only what the user actually took is evidence.
 */
import type { BookingFacts } from './learning-facts.repository.js';
import { buildIdempotencyKey } from './preference-event.repository.js';
import type { EvidenceSource, RecordPreferenceEventInput } from './preference-learning.types.js';
import { validatePreference } from './preference-validator.js';
import { PREFERENCE_KEY } from './preference-signal.parser.js';

export interface SeatRecommendationRef {
  id: string;
  /** The seats the agent suggested, in display order. */
  recommendedSeats: readonly string[];
}

export interface BookingEvidenceInput {
  facts: Pick<BookingFacts, 'bookingId' | 'userId' | 'status' | 'seatIds' | 'startHour' | 'genres' | 'confirmedAt'>;
  sessionId: string | null;
  /** The booking is for someone else. */
  forOther: boolean;
  recommendation: SeatRecommendationRef | null;
}

export interface RecommendationResolution {
  id: string;
  outcome: 'accepted' | 'modified';
  selectedSeats: readonly string[];
}

export interface BookingEvidence {
  events: RecordPreferenceEventInput[];
  /** How the booking answered the seat suggestion, when there was one. */
  resolution: RecommendationResolution | null;
  /** Why nothing was learned, when that is the case. */
  skipped: 'booking_not_confirmed' | 'no_observations' | null;
}

type Position = 'front' | 'middle' | 'back';

const ROW_POSITION: Readonly<Record<string, Position>> = {
  A: 'front', B: 'front', C: 'front',
  D: 'middle', E: 'middle', F: 'middle', G: 'middle',
  H: 'back', I: 'back', J: 'back',
};

/** The row band most of the seats are in, or null when the seats are spread evenly (no clear choice). */
export const seatPosition = (seatIds: readonly string[]): Position | null => {
  const counts = new Map<Position, number>();
  for (const seat of seatIds) {
    const position = ROW_POSITION[seat.charAt(0).toUpperCase()];
    if (position) counts.set(position, (counts.get(position) ?? 0) + 1);
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  const [top, runnerUp] = ranked;
  return top && top[1] !== runnerUp?.[1] ? top[0] : null;
};

export const timeBucket = (hour: number): 'morning' | 'afternoon' | 'evening' | 'night' => {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
};

const GENRE_ALIASES: Readonly<Record<string, string>> = { 'science fiction': 'sci-fi', 'sci fi': 'sci-fi', scifi: 'sci-fi' };

export const canonicalGenre = (name: string): string | null => {
  const lower = name.trim().toLowerCase();
  try {
    return validatePreference(PREFERENCE_KEY.GENRE, GENRE_ALIASES[lower] ?? lower).value;
  } catch {
    return null;
  }
};

const sameSeats = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export const classifyBooking = ({ facts, sessionId, forOther, recommendation }: BookingEvidenceInput): BookingEvidence => {
  if (facts.status !== 'CONFIRMED') return { events: [], resolution: null, skipped: 'booking_not_confirmed' };

  const observations: { key: string; value: string; fromSeats: boolean }[] = [];
  const position = seatPosition(facts.seatIds);
  if (position) observations.push({ key: PREFERENCE_KEY.SEAT_POSITION, value: position, fromSeats: true });
  observations.push({ key: PREFERENCE_KEY.TIME, value: timeBucket(facts.startHour), fromSeats: false });
  for (const genre of new Set(facts.genres.map(canonicalGenre))) {
    if (genre) observations.push({ key: PREFERENCE_KEY.GENRE, value: genre, fromSeats: false });
  }

  const resolution: RecommendationResolution | null = recommendation
    ? {
        id: recommendation.id,
        outcome: sameSeats(recommendation.recommendedSeats, facts.seatIds) ? 'accepted' : 'modified',
        selectedSeats: facts.seatIds,
      }
    : null;

  const events = observations.map(({ key, value, fromSeats }): RecordPreferenceEventInput => {
    let evidenceSource: EvidenceSource = 'independent_selection';
    if (forOther) evidenceSource = 'booking_for_other';
    else if (fromSeats && resolution) evidenceSource = resolution.outcome === 'accepted' ? 'recommendation_accepted' : 'recommendation_modified';

    return {
      userId: facts.userId,
      sessionId,
      bookingId: facts.bookingId,
      recommendationId: fromSeats && resolution ? resolution.id : null,
      eventType: 'booking_completed',
      key,
      value,
      evidenceSource,
      scope: forOther ? 'session' : 'permanent',
      polarity: 'positive',
      context: { attribution: evidenceSource },
      idempotencyKey: buildIdempotencyKey('booking', facts.bookingId, key, value),
      occurredAt: facts.confirmedAt,
    };
  });

  return events.length === 0 ? { events, resolution, skipped: 'no_observations' } : { events, resolution, skipped: null };
};
