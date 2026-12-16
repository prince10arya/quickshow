import { useState, useEffect, useCallback } from 'react';
import { ArrowRight, CalendarBlank, Clock, CaretLeft, CaretRight, Star } from '@phosphor-icons/react';
import { useNavigate } from 'react-router-dom';
import { useAppContext } from '../context/AppContext';
import timeFormat from '../lib/timeFormat';

const SLIDE_INTERVAL = 6000;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const HeroSection = () => {
  const navigate = useNavigate();
  const { shows } = useAppContext();
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);

  const total = shows.length;
  const canSlide = total > 1;

  const goTo = useCallback((index) => setCurrent((index + total) % total), [total]);

  useEffect(() => {
    if (!canSlide || paused || prefersReducedMotion()) return;
    const id = setTimeout(() => goTo(current + 1), SLIDE_INTERVAL);
    return () => clearTimeout(id);
  }, [canSlide, paused, current, goTo]);

  if (total === 0) {
    return (
      <section className="page-gutter relative flex h-[70vh] min-h-[520px] items-end pb-20">
        <div className="max-w-xl">
          <h1 className="text-4xl font-bold tracking-tight md:text-6xl">Welcome to QuickShow</h1>
          <p className="mt-4 text-zinc-400">Book your favourite movies in a few taps.</p>
          <button className="btn-primary mt-8 h-12 px-7 text-sm" onClick={() => navigate('/movies')}>
            Explore movies <ArrowRight size={18} weight="bold" />
          </button>
        </div>
      </section>
    );
  }

  const show = shows[Math.min(current, total - 1)];
  const movie = show.movie ?? show;
  const genres = movie.genres?.slice(0, 3).join(', ');
  const year = movie.release_date?.split('-')[0];

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Now showing"
      className="relative isolate h-[88vh] min-h-[600px] max-h-[880px] overflow-hidden"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {/* Backdrops: blurred posters, cross-faded */}
      {shows.map((s, i) => {
        const m = s.movie ?? s;
        return (
          <div
            key={s._id ?? i}
            aria-hidden="true"
            className={`absolute inset-0 -z-20 transition-opacity duration-700 ease-out ${i === current ? 'opacity-100' : 'opacity-0'}`}
          >
            <img src={m.poster_path} alt="" className="h-full w-full object-cover object-top opacity-70 lg:scale-110 lg:object-center lg:opacity-45 lg:blur-2xl" />
          </div>
        );
      })}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-zinc-950 via-zinc-950/80 to-zinc-950/30" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-zinc-950 via-transparent to-zinc-950/60" />

      <div className="page-gutter flex h-full items-end gap-12 pb-20 pt-28 md:items-center md:pb-16">
        <div key={current} className="max-w-xl animate-[hero-in_500ms_var(--ease-out-strong)_both] motion-reduce:animate-none">
          {movie.vote_average != null && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary ring-1 ring-primary/30">
              <Star size={14} weight="fill" />
              {Number(movie.vote_average).toFixed(1)} rating
            </span>
          )}

          <h1 className="mt-4 text-balance text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl lg:text-7xl">
            {movie.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-zinc-300">
            {genres && <span>{genres}</span>}
            {year && (
              <span className="inline-flex items-center gap-1.5">
                <CalendarBlank size={16} className="text-zinc-500" /> {year}
              </span>
            )}
            {movie.runtime ? (
              <span className="inline-flex items-center gap-1.5">
                <Clock size={16} className="text-zinc-500" /> {timeFormat(movie.runtime)}
              </span>
            ) : null}
          </div>

          {movie.overview && (
            <p className="mt-5 line-clamp-3 max-w-lg text-[15px] leading-relaxed text-zinc-400">{movie.overview}</p>
          )}

          <div className="mt-8 flex flex-wrap gap-3">
            <button className="btn-primary h-12 px-7 text-sm" onClick={() => navigate(`/movies/${show._id}/book`)}>
              Book tickets <ArrowRight size={18} weight="bold" />
            </button>
            <button className="btn-ghost h-12 px-7 text-sm" onClick={() => navigate('/movies')}>
              All movies
            </button>
          </div>
        </div>

        <img
          key={`poster-${current}`}
          src={movie.poster_path}
          alt={`${movie.title} poster`}
          className="ml-auto hidden aspect-[2/3] w-64 rounded-2xl object-cover shadow-2xl shadow-black/60 ring-1 ring-white/10 lg:block xl:w-72 animate-[hero-in_600ms_var(--ease-out-strong)_both] motion-reduce:animate-none"
        />
      </div>

      {canSlide && (
        <>
          <div className="page-gutter absolute inset-x-0 bottom-6 flex items-center justify-end gap-3">
            <button onClick={() => goTo(current - 1)} aria-label="Previous movie"
              className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-zinc-950/40 text-white backdrop-blur transition hover:bg-white/10">
              <CaretLeft size={18} weight="bold" />
            </button>
            <div className="flex items-center gap-1.5">
              {shows.map((_, i) => (
                <button
                  key={i}
                  onClick={() => goTo(i)}
                  aria-label={`Go to movie ${i + 1} of ${total}`}
                  aria-current={i === current}
                  className={`h-1.5 rounded-full transition-all duration-300 ${i === current ? 'w-6 bg-primary' : 'w-1.5 bg-white/30 hover:bg-white/60'}`}
                />
              ))}
            </div>
            <button onClick={() => goTo(current + 1)} aria-label="Next movie"
              className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-zinc-950/40 text-white backdrop-blur transition hover:bg-white/10">
              <CaretRight size={18} weight="bold" />
            </button>
          </div>
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/5">
            <div
              key={`${current}-${paused}`}
              className="h-full bg-primary motion-reduce:hidden"
              style={{
                animation: paused ? 'none' : `hero-progress ${SLIDE_INTERVAL}ms linear forwards`,
                width: paused ? 0 : undefined,
              }}
            />
          </div>
        </>
      )}
    </section>
  );
};

export default HeroSection;
