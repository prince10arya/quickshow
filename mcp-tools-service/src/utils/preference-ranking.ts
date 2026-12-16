/**
 * Soft-preference ordering for tool results.
 *
 * Preferences only ORDER what is already valid. Availability, ticket count, adjacency and the catalog decide what is
 * valid; nothing here removes, adds or invents an option, so a preference can never override a hard constraint.
 * Every function returns the input order unchanged when no preference is given.
 */
import { CHAT_CONFIG } from '../config/chat.config.js';
import { seatIds } from './seat.js';

export const SEAT_POSITIONS = ['front', 'middle', 'back'] as const;
export type SeatPosition = (typeof SEAT_POSITIONS)[number];
export const TIME_BANDS = ['morning', 'afternoon', 'evening', 'night'] as const;
export type TimeBand = (typeof TIME_BANDS)[number];

/** Rows A-C are the front, D-G the middle and H-J the back. Keep in step with the server's evidence classifier. */
const ROW_POSITION: Readonly<Record<string, SeatPosition>> = {
  A: 'front', B: 'front', C: 'front', D: 'middle', E: 'middle', F: 'middle', G: 'middle', H: 'back', I: 'back', J: 'back',
};

export const seatPosition = (seat: string): SeatPosition | null => ROW_POSITION[seat.charAt(0).toUpperCase()] ?? null;

export interface SeatPreferences {
  preferredPosition?: SeatPosition | undefined;
  avoidPositions?: readonly SeatPosition[] | undefined;
}

const SEATS_PER_ROW = 9;
const CENTER = (SEATS_PER_ROW + 1) / 2;

/** Every free run of `ticketCount` adjacent seats in one row, in natural (row by row) order. */
const allContiguousGroups = (occupied: ReadonlySet<string>, ticketCount: number): string[][] => {
  const groups: string[][] = [];
  for (const row of seatIds()) {
    for (let start = 0; start <= row.length - ticketCount; start += 1) {
      const group = row.slice(start, start + ticketCount);
      if (group.every((seat) => !occupied.has(seat))) groups.push(group);
    }
  }
  return groups;
};

const groupPosition = (group: readonly string[]): SeatPosition | null => (group[0] ? seatPosition(group[0]) : null);

/** Distance of the group's middle from the middle of the row (0 is dead centre). */
const offCentre = (group: readonly string[]): number => {
  const numbers = group.map((seat) => Number(seat.slice(1)));
  return Math.abs((Math.min(...numbers) + Math.max(...numbers)) / 2 - CENTER);
};

export interface RankedSeats {
  /** Best first. Every group is a valid, free, adjacent run. */
  groups: string[][];
  /** Preferences that could not be met, so the caller can say so instead of pretending. */
  unmet: string[];
}

/**
 * Orders the valid seat groups: preferred band first, avoided bands last, then closest to the row centre, then natural order.
 * Without preferences the natural order is kept, so the first group is what `findContiguousSeats` returns.
 */
export const rankContiguousGroups = (
  occupiedSeats: readonly string[],
  ticketCount: number,
  { preferredPosition, avoidPositions = [] }: SeatPreferences = {}
): RankedSeats => {
  const groups = allContiguousGroups(new Set(occupiedSeats), ticketCount);
  if (!preferredPosition && avoidPositions.length === 0) return { groups, unmet: [] };

  const avoid = new Set<SeatPosition | null>(avoidPositions);
  const tier = (group: readonly string[]): number => {
    const position = groupPosition(group);
    if (position && avoid.has(position)) return 2;
    return preferredPosition && position !== preferredPosition ? 1 : 0;
  };
  const ranked = groups
    .map((group, index) => ({ group, index, tier: tier(group) }))
    .sort((a, b) => a.tier - b.tier || offCentre(a.group) - offCentre(b.group) || a.index - b.index)
    .map(({ group }) => group);

  const best = ranked[0];
  const unmet: string[] = [];
  if (best && preferredPosition && groupPosition(best) !== preferredPosition) unmet.push(`${preferredPosition}-row seats are not available together`);
  if (best && groupPosition(best) && avoid.has(groupPosition(best))) unmet.push(`only ${groupPosition(best)}-row seats are available together`);
  return { groups: ranked, unmet };
};

// --- movies -----------------------------------------------------------------------------------

const GENRE_ALIASES: Readonly<Record<string, string>> = { 'science fiction': 'sci-fi', 'sci fi': 'sci-fi', scifi: 'sci-fi' };

export const genreKey = (name: string): string => {
  const lower = name.trim().toLowerCase();
  return GENRE_ALIASES[lower] ?? lower;
};

/** Movies the user likes first, movies they dislike last, everything else in between. Nothing is hidden. */
export const rankMoviesByGenre = <T extends { genres: readonly string[] }>(
  movies: readonly T[],
  preferred: readonly string[] = [],
  avoid: readonly string[] = []
): T[] => {
  if (preferred.length === 0 && avoid.length === 0) return [...movies];
  const like = new Set(preferred.map(genreKey));
  const dislike = new Set(avoid.map(genreKey));
  const tier = (movie: T): number => {
    const genres = movie.genres.map(genreKey);
    if (genres.some((g) => dislike.has(g)) && !genres.some((g) => like.has(g))) return 2;
    return genres.some((g) => like.has(g)) ? 0 : 1;
  };
  return movies.map((movie, index) => ({ movie, index, tier: tier(movie) })).sort((a, b) => a.tier - b.tier || a.index - b.index).map(({ movie }) => movie);
};

// --- shows ------------------------------------------------------------------------------------

export const timeBand = (hour: number): TimeBand => {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
};

const hourFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: CHAT_CONFIG.TIME_ZONE, hour: '2-digit', hour12: false });
const localHour = (date: string | number | Date): number => Number(hourFormatter.format(new Date(date))) % 24;

/** Shows in the preferred part of the day first, each group keeping its original (chronological) order. Nothing is hidden. */
export const rankShowsByTime = <T extends { startsAt: string | number | Date }>(shows: readonly T[], preferred?: TimeBand): T[] => {
  if (!preferred) return [...shows];
  return shows
    .map((show, index) => ({ show, index, tier: timeBand(localHour(show.startsAt)) === preferred ? 0 : 1 }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map(({ show }) => show);
};
