import { FilmSlate, Star } from '@phosphor-icons/react';

export const MovieGridWidget = ({ widget, onSelectPrompt }) => {
  const movies = widget?.movies || [];
  if (!movies.length) return null;

  return (
    <section className="w-full">
      <h4 className="mb-2.5 flex items-baseline justify-between text-sm font-medium text-white">
        {widget.genre ? `${widget.genre} movies` : 'Now showing'}
        <span className="text-xs font-normal text-zinc-500">{movies.length} titles</span>
      </h4>

      <ul className="no-scrollbar flex snap-x gap-3 overflow-x-auto pb-1">
        {movies.map((movie) => (
          <li key={movie.id} className="flex w-32 shrink-0 snap-start flex-col">
            <button
              type="button"
              onClick={() => onSelectPrompt(`Tell me more about the movie ${movie.title}`)}
              className="group relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-zinc-900 text-left"
              aria-label={`Details for ${movie.title}`}
            >
              {movie.poster ? (
                <img
                  src={movie.poster}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 ease-(--ease-out-strong) group-hover:scale-[1.04]"
                />
              ) : (
                <span className="grid h-full place-items-center text-zinc-700">
                  <FilmSlate className="h-8 w-8" aria-hidden="true" />
                </span>
              )}
              {movie.rating && (
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-zinc-950/80 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
                  <Star weight="fill" className="h-3 w-3 text-primary" aria-hidden="true" />
                  {movie.rating}
                </span>
              )}
            </button>

            <p className="mt-2 truncate text-sm font-medium text-white">{movie.title}</p>
            {movie.genres?.length > 0 && (
              <p className="truncate text-xs text-zinc-500">{movie.genres.slice(0, 2).join(', ')}</p>
            )}

            <button
              type="button"
              onClick={() => onSelectPrompt(`Show showtimes for ${movie.title}`)}
              className="btn-ghost mt-2.5 h-8 w-full text-xs"
            >
              Showtimes
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default MovieGridWidget;
