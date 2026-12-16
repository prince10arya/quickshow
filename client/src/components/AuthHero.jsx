import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { assets } from '../assets/assets';
import { useAppContext } from '../context/AppContext';

const COLUMN_COUNT = 3;
const MIN_CARDS_PER_LOOP = 8; // one loop must be taller than the panel so the seam never shows
const SECONDS_PER_CARD = [8.5, 11, 9.5]; // uneven so the columns drift apart; same speed whatever the card count

// Cards (image + description) falling in an endless loop. Decorative: the movies are on the site proper.
const RainColumn = ({ cards, secondsPerCard, offset, className = '' }) => {
  const loop = Array.from({ length: Math.ceil(MIN_CARDS_PER_LOOP / cards.length) }, () => cards).flat();
  const duration = loop.length * secondsPerCard;
  return (
    <div className={`overflow-hidden ${className}`}>
      <div
        className="flex animate-[card-rain_70s_linear_infinite] flex-col gap-4 motion-reduce:animate-none"
        style={{ animationDuration: `${duration}s`, animationDelay: `-${(offset * duration) % duration}s` }}
      >
        {[...loop, ...loop].map((card, i) => (
          <article key={i} className="overflow-hidden rounded-2xl bg-white/[0.04] ring-1 ring-inset ring-white/10 backdrop-blur-sm">
            <img src={card.image} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover object-top" />
            <p className="line-clamp-4 p-4 text-sm leading-relaxed text-zinc-300">{card.text}</p>
          </article>
        ))}
      </div>
    </div>
  );
};

// Left panel of the login page: every movie in the catalogue (image + description) rains down behind the headline.
const AuthHero = () => {
  const { axios } = useAppContext();
  const [cards, setCards] = useState([]);

  useEffect(() => {
    let live = true;
    axios
      .get('/api/shows/catalog')
      .then(({ data }) => {
        if (!live || !data.success) return;
        setCards(
          data.movies.flatMap((m) => {
            const text = m.overview?.trim();
            const image = m.backdrop_path?.[0] || m.poster_path;
            return text && image ? [{ text, image }] : [];
          })
        );
      })
      .catch(() => {}); // purely decorative: the headline alone is a fine fallback
    return () => { live = false; };
  }, [axios]);

  // Plenty of movies: each column gets its own share. Few movies: every column cycles all of them, started at a different card.
  const columns = Array.from({ length: COLUMN_COUNT }, (_, c) =>
    cards.length >= COLUMN_COUNT * 3
      ? cards.filter((_, i) => i % COLUMN_COUNT === c)
      : [...cards.slice(c), ...cards.slice(0, c)]
  );
  const populated = cards.length > 0;

  return (
    <aside className="relative isolate hidden overflow-hidden bg-zinc-900 lg:block">
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_30%_30%,rgb(248_69_101/0.14),transparent)]" />
      {populated && (
        <div aria-hidden="true" className="absolute inset-0 -z-10 grid grid-cols-2 gap-4 px-6 [mask-image:linear-gradient(to_bottom,transparent_12%,black_30%,black_55%,transparent_92%)] xl:grid-cols-3">
          {columns.map((col, c) => (
            <RainColumn key={c} cards={col} secondsPerCard={SECONDS_PER_CARD[c]} offset={c * 0.31} className={c === 2 ? 'hidden xl:block' : ''} />
          ))}
        </div>
      )}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-zinc-950 via-zinc-950/40 to-transparent" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-transparent to-zinc-950/60" />

      <div className="flex h-full flex-col justify-between p-10 xl:p-14">
        <Link to="/" aria-label="QuickShow home" className="w-fit">
          <img src={assets.logo} alt="QuickShow" className="h-8" />
        </Link>
        <div>
          <h2 className="max-w-md text-4xl font-semibold leading-tight tracking-tight text-white xl:text-5xl">Your next movie night starts here.</h2>
          <p className="mt-4 max-w-sm text-base text-zinc-300">Pick a date, choose your seats and pay in a few taps.</p>
        </div>
      </div>
    </aside>
  );
};

export default AuthHero;
