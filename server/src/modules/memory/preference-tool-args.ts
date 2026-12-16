import { PREFERENCE_KEY } from './preference-signal.parser.js';
import type { ResolvedPreference } from './preference-resolver.js';

/** Soft ordering inputs of the catalog tools. Mirrors the optional inputs of the MCP tools; every field may be absent. */
export interface ToolPreferenceArgs {
  suggest_contiguous_seats?: { preferredPosition?: string; avoidPositions?: string[] };
  list_all_movies?: { preferredGenres?: string[]; avoidGenres?: string[] };
  search_upcoming_shows?: { preferredTime?: string };
}

const values = (resolved: readonly ResolvedPreference[], key: string, polarity: 'positive' | 'negative') =>
  resolved.filter((p) => p.key === key && p.polarity === polarity && p.tier !== 'candidate').map((p) => p.value);

const nonEmpty = <T extends object>(input: T): T | undefined => (Object.values(input).some((v) => v !== undefined) ? input : undefined);

/**
 * Turns resolved preferences into tool inputs. Only what the user said now, said outright or the system has learned
 * enough about counts: an unconfirmed candidate never changes what the user sees. Tools use these to ORDER valid
 * options; they cannot widen or filter what is available.
 */
export const toToolPreferenceArgs = (resolved: readonly ResolvedPreference[]): ToolPreferenceArgs => {
  const seat = values(resolved, PREFERENCE_KEY.SEAT_POSITION, 'positive')[0];
  const avoidSeats = values(resolved, PREFERENCE_KEY.SEAT_POSITION, 'negative');
  const genres = values(resolved, PREFERENCE_KEY.GENRE, 'positive');
  const avoidGenres = values(resolved, PREFERENCE_KEY.GENRE, 'negative');
  const time = values(resolved, PREFERENCE_KEY.TIME, 'positive')[0];

  const args: ToolPreferenceArgs = {};
  const seats = nonEmpty({ preferredPosition: seat, avoidPositions: avoidSeats.length ? avoidSeats : undefined });
  const movies = nonEmpty({ preferredGenres: genres.length ? genres : undefined, avoidGenres: avoidGenres.length ? avoidGenres : undefined });
  const shows = nonEmpty({ preferredTime: time });
  if (seats) args.suggest_contiguous_seats = seats;
  if (movies) args.list_all_movies = movies;
  if (shows) args.search_upcoming_shows = shows;
  return args;
};
