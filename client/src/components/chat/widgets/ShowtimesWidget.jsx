import { useMemo } from 'react';
import { CalendarBlank, Clock, FilmSlate, Star } from '@phosphor-icons/react';

const LOW_SEATS = 8;

const availability = (show) => {
  if (show.isHouseFull || show.availableSeats === 0) return { label: 'Sold out', tone: 'text-zinc-600' };
  if (show.availableSeats <= LOW_SEATS) return { label: `${show.availableSeats} left`, tone: 'text-primary' };
  return { label: `${show.availableSeats} seats`, tone: 'text-zinc-500' };
};

/**
 * Generative UI showtimes card.
 * Maps MCP search_upcoming_shows output to show slots grouped by movie and date.
 *
 * @param {{
 *   widget: { shows: Array<Record<string, any>> },
 *   onSelectPrompt: (prompt: string) => void
 * }} props
 */
export const ShowtimesWidget = ({ widget, onSelectPrompt }) => {
  const shows = useMemo(() => widget?.shows || [], [widget]);

  const movieGroups = useMemo(() => {
    const map = new Map();
    for (const show of shows) {
      const key = show.movieId || show.title;
      if (!map.has(key)) {
        map.set(key, {
          key,
          title: show.title || 'Showtimes',
          poster: show.poster || null,
          genres: show.genres || [],
          rating: show.rating || null,
          runtime: show.runtime || null,
          dates: new Map(),
        });
      }
      const dates = map.get(key).dates;
      const dateKey = show.dateLabel || show.date;
      if (!dates.has(dateKey)) dates.set(dateKey, []);
      dates.get(dateKey).push(show);
    }
    return Array.from(map.values());
  }, [shows]);

  if (!shows.length) return null;

  return (
    <div className="flex w-full flex-col gap-3">
      {movieGroups.map((movie) => (
        <section key={movie.key} className="overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/60">
          <header className="flex gap-3 p-3">
            <div className="aspect-[2/3] w-12 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
              {movie.poster ? (
                <img src={movie.poster} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full place-items-center text-zinc-600">
                  <FilmSlate className="h-5 w-5" aria-hidden="true" />
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-col justify-center">
              <h4 className="truncate text-sm font-semibold text-white">{movie.title}</h4>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                {movie.rating && (
                  <span className="inline-flex items-center gap-1">
                    <Star weight="fill" className="h-3 w-3 text-primary" aria-hidden="true" />
                    {movie.rating}
                  </span>
                )}
                {movie.runtime && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {movie.runtime}
                  </span>
                )}
                {movie.genres.length > 0 && <span className="truncate">{movie.genres.slice(0, 2).join(', ')}</span>}
              </p>
            </div>
          </header>

          <div className="space-y-3 border-t border-white/5 p-3">
            {Array.from(movie.dates.entries()).map(([dateLabel, dateShows]) => (
              <div key={dateLabel}>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                  <CalendarBlank className="h-3.5 w-3.5" aria-hidden="true" />
                  {dateLabel}
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {dateShows.map((show) => {
                    const { label, tone } = availability(show);
                    const soldOut = label === 'Sold out';
                    return (
                      <button
                        key={show.showId}
                        type="button"
                        disabled={soldOut}
                        onClick={() =>
                          onSelectPrompt(`I want to book 2 tickets for ${show.title} on ${show.date} at ${show.time}`)
                        }
                        aria-label={`${show.time}, ${label}, ₹${show.price}`}
                        className="flex flex-col items-start rounded-xl border border-white/10 px-2.5 py-2 text-left transition-[border-color,background-color,transform] duration-150 hover:border-primary/60 hover:bg-primary/5 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-white/10 disabled:hover:bg-transparent"
                      >
                        <span className="text-sm font-semibold text-white">{show.time}</span>
                        <span className={`mt-0.5 text-[11px] ${tone}`}>{label}</span>
                        <span className="mt-1 text-[11px] text-zinc-400">₹{show.price}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <p className="text-xs text-zinc-500">Pick a time to choose your seats.</p>
    </div>
  );
};

export default ShowtimesWidget;
