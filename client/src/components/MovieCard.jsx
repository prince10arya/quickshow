import { Star, Clock } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import timeFormat from '../lib/timeFormat';

const MovieCard = ({ movie }) => {
  const year = movie.release_date ? new Date(movie.release_date).getFullYear() : null;
  const genres = movie.genres?.slice(0, 2).join(', ');

  return (
    <Link
      to={`/movies/${movie._id}`}
      onClick={() => window.scrollTo(0, 0)}
      className="group flex flex-col rounded-2xl text-white outline-offset-4"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/10">
        <img
          src={movie.poster_path}
          alt={movie.title}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 ease-(--ease-out-strong) group-hover:scale-[1.04]"
        />
        {movie.vote_average != null && (
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-zinc-950/80 px-2 py-0.5 text-xs font-semibold backdrop-blur">
            <Star size={12} weight="fill" className="text-primary" />
            {Number(movie.vote_average).toFixed(1)}
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 translate-y-full bg-gradient-to-t from-zinc-950 to-transparent p-3 pt-10 transition-transform duration-300 ease-(--ease-out-strong) group-hover:translate-y-0 group-focus-visible:translate-y-0">
          <span className="btn-ghost h-9 w-full bg-zinc-950/70 text-xs backdrop-blur">View details</span>
        </div>
      </div>

      <h3 className="mt-3 truncate text-[15px] font-semibold">{movie.title}</h3>
      <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-zinc-400">
        {[year, genres].filter(Boolean).join(' · ')}
        {movie.runtime ? (
          <>
            <span aria-hidden="true">·</span>
            <Clock size={12} className="shrink-0" />
            {timeFormat(movie.runtime)}
          </>
        ) : null}
      </p>
    </Link>
  );
};

export const MovieGrid = ({ movies }) => (
  <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:gap-x-6 lg:grid-cols-4 xl:grid-cols-5">
    {movies.map((movie) => (
      <MovieCard key={movie._id} movie={movie} />
    ))}
  </div>
);

export default MovieCard;
