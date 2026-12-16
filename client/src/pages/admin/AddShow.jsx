import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle, Circle, FilmSlate, Star, X } from '@phosphor-icons/react';
import Title from '../../components/admin/Title';
import Poster from '../../components/admin/Poster';
import { SearchInput } from '../../components/admin/TableBits';
import { EmptyState, ErrorState, Panel, Skeleton } from '../../components/admin/ui';
import useAdminResource from '../../components/admin/useAdminResource';
import { SEATS_PER_SHOW, formatMoney } from '../../lib/adminAnalytics';
import { kConverter } from '../../lib/kConverter';
import { useAppContext } from '../../context/AppContext';

const pad = (n) => String(n).padStart(2, '0');
const nowLocalInput = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const formatDay = (date) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

const formatTime = (time) => {
  const [h, m] = time.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

const fieldClass =
  'h-11 rounded-lg border border-white/10 bg-white/5 px-3 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-primary/60';

const StepLabel = ({ n, children, htmlFor }) => (
  <label htmlFor={htmlFor} className="mb-3 flex items-center gap-2.5 text-sm font-semibold text-zinc-100">
    <span className="grid h-5 w-5 place-items-center rounded-full bg-white/10 text-[11px] tabular-nums text-zinc-300" aria-hidden="true">{n}</span>
    {children}
  </label>
);

const MovieGridSkeleton = () => (
  <div role="status" aria-label="Loading movies" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
    {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[2/3] rounded-xl" />)}
  </div>
);

const AddShow = () => {
  const currency = import.meta.env.VITE_CURRENCY ?? '';
  const { axios } = useAppContext();
  const { data, status, error, reload } = useAdminResource('/api/shows/nowshowing');

  const [selectedId, setSelectedId] = useState(null);
  const priceRef = useRef(null);
  const [query, setQuery] = useState('');
  const [price, setPrice] = useState('');
  const [dateTimeInput, setDateTimeInput] = useState('');
  const [selection, setSelection] = useState({}); // { 'YYYY-MM-DD': ['HH:mm', ...] }
  const [inputError, setInputError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // The price field appears on the chosen card; move focus there so the next step is one keystroke away.
  useEffect(() => {
    if (selectedId) priceRef.current?.focus({ preventScroll: true });
  }, [selectedId]);

  const movies = useMemo(() => (data?.movies ?? []).filter(Boolean), [data]);
  const selected = movies.find((m) => m.id === selectedId) ?? null;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? movies.filter((m) => (m.originalTitle ?? '').toLowerCase().includes(q)) : movies;
  }, [movies, query]);

  const dates = Object.keys(selection).sort();
  const showtimeCount = dates.reduce((n, d) => n + selection[d].length, 0);
  const priceNumber = Number(price);
  const priceValid = price !== '' && Number.isFinite(priceNumber) && priceNumber > 0;

  const checklist = [
    { done: Boolean(selected), label: 'Choose a movie' },
    { done: priceValid, label: 'Set a ticket price on the movie card' },
    { done: showtimeCount > 0, label: 'Add at least one showtime' },
  ];
  const ready = checklist.every((c) => c.done);

  const addTime = () => {
    const [date, time] = dateTimeInput.split('T');
    if (!date || !time) return setInputError('Pick a date and time first.');
    if (new Date(dateTimeInput) < new Date()) return setInputError('That time has already passed.');
    if (selection[date]?.includes(time)) return setInputError('That showtime is already in the list.');
    setInputError('');
    setSelection((prev) => ({ ...prev, [date]: [...(prev[date] ?? []), time].sort() }));
  };

  const removeTime = (date, time) =>
    setSelection((prev) => {
      const times = prev[date].filter((t) => t !== time);
      if (times.length === 0) {
        const { [date]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [date]: times };
    });

  const submit = async () => {
    if (!ready || submitting) return;
    setSubmitting(true);
    try {
      const payload = {
        movieId: selected.id,
        showsInput: dates.map((date) => ({ date, time: selection[date] })),
        showPrice: priceNumber,
      };
      const { data: res } = await axios.post('/api/shows/addshow', payload);
      if (res.success) {
        toast.success(res.message || 'Shows added.');
        setSelectedId(null);
        setSelection({});
        setDateTimeInput('');
        setPrice('');
      } else {
        toast.error(res.message || 'Could not add the shows.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not add the shows. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const loading = status === 'loading' && !data;
  const failed = status === 'error' && !data;

  return (
    <div className="space-y-6">
      <Title title="Add show" description="Pick a movie, set its price and schedule one or more showtimes." />

      {failed ? (
        <ErrorState title="Could not load movies" message={error} onRetry={reload} />
      ) : !loading && movies.length === 0 ? (
        <EmptyState icon={FilmSlate} title="No movies are playing now" description="Movies that are now showing appear here once they are available to schedule." />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-6">
            <Panel>
              <StepLabel n={1}>Choose a movie and set its price</StepLabel>
              <div className="mb-4">
                <SearchInput value={query} onChange={setQuery} label="Search movies" placeholder="Search movies" />
              </div>
              <div className="sr-only" aria-live="polite">{loading ? '' : `${filtered.length} movies`}</div>
              {loading ? (
                <MovieGridSkeleton />
              ) : filtered.length === 0 ? (
                <EmptyState compact icon={FilmSlate} title={`No movies match "${query.trim()}"`} description="Check the spelling or clear the search." />
              ) : (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {filtered.map((movie) => {
                    const active = movie.id === selectedId;
                    return (
                      <li key={movie.id} className="relative">
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedId(active ? null : movie.id)}
                          className={`group block w-full cursor-pointer rounded-xl text-left outline-offset-4 transition-opacity ${selectedId && !active ? 'opacity-60 hover:opacity-100' : ''}`}
                        >
                          <span className={`relative block aspect-[2/3] overflow-hidden rounded-xl bg-zinc-800 ring-2 transition-shadow ${active ? 'ring-primary' : 'ring-transparent group-hover:ring-white/20'}`}>
                            <img src={movie.primaryImage} alt="" loading="lazy" className="h-full w-full object-cover" />
                            {active && (
                              <span className="absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-primary text-white">
                                <CheckCircle size={16} weight="fill" aria-hidden="true" />
                              </span>
                            )}
                            <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/70 px-2 py-1.5 text-xs">
                              <span className="inline-flex items-center gap-1 text-zinc-200">
                                <Star size={12} weight="fill" className="text-primary" aria-hidden="true" />
                                {(movie.averageRating || 0).toFixed(1)}
                              </span>
                              <span className="text-zinc-400">{kConverter(movie.numVotes || 0)} votes</span>
                            </span>
                          </span>
                          <span className="mt-2 block truncate text-sm font-medium text-zinc-100">{movie.originalTitle}</span>
                          <span className="block text-xs text-zinc-500">{movie.releaseDate}</span>
                        </button>
                        {active && (
                          <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]">
                            <div className="pointer-events-auto absolute inset-x-2 bottom-2 rounded-lg bg-zinc-950/90 p-2 ring-1 ring-white/10 backdrop-blur-sm">
                              <label htmlFor="price-input" className="mb-1 block text-[11px] font-medium text-zinc-300">Price per seat</label>
                              <div className="flex h-9 items-center rounded-md border border-white/15 bg-white/5 focus-within:border-primary/60">
                                <span className="pl-2 text-xs text-zinc-400" aria-hidden="true">{currency}</span>
                                <input
                                  ref={priceRef}
                                  id="price-input"
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step="any"
                                  value={price}
                                  onChange={(e) => setPrice(e.target.value)}
                                  placeholder="250"
                                  className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-sm tabular-nums text-zinc-100 outline-none placeholder:text-zinc-500"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </div>

          <aside className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:thin]">
            <Panel className="order-2 lg:order-1" title="Summary" description="Review before publishing">
              <div className="flex items-center gap-3">
                <Poster src={selected?.primaryImage} title={selected?.originalTitle} className="h-16 w-11" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-100">{selected?.originalTitle ?? 'No movie selected'}</p>
                  <p className="text-xs text-zinc-500">{selected?.releaseDate ?? 'Choose one in step 1'}</p>
                </div>
              </div>
              <dl className="mt-4 space-y-2 border-t border-white/10 pt-4 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-zinc-400">Price per seat</dt><dd className="tabular-nums text-zinc-100">{priceValid ? formatMoney(priceNumber, currency) : 'Not set'}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-zinc-400">Showtimes</dt><dd className="tabular-nums text-zinc-100">{showtimeCount}</dd></div>
                <div className="flex justify-between gap-3">
                  <dt className="text-zinc-400">Sold-out potential</dt>
                  <dd className="tabular-nums text-zinc-100">{priceValid && showtimeCount ? formatMoney(priceNumber * SEATS_PER_SHOW * showtimeCount, currency) : 'n/a'}</dd>
                </div>
              </dl>
              <ul className="mt-4 space-y-1.5 border-t border-white/10 pt-4">
                {checklist.map((item) => (
                  <li key={item.label} className={`flex items-center gap-2 text-xs ${item.done ? 'text-zinc-300' : 'text-zinc-500'}`}>
                    {item.done ? <CheckCircle size={14} weight="fill" className="text-primary" aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                    {item.label}
                    <span className="sr-only">{item.done ? '(done)' : '(missing)'}</span>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={submit} disabled={!ready || submitting} className="btn-primary mt-5 h-11 w-full text-sm">
                {submitting ? 'Adding shows…' : `Add ${showtimeCount || ''} ${showtimeCount === 1 ? 'show' : 'shows'}`.replace(/\s+/g, ' ')}
              </button>
              <Link to="/admin/list-shows" className="mt-3 block text-center text-xs text-zinc-500 transition-colors hover:text-zinc-200">View scheduled shows</Link>
            </Panel>

            <Panel className="@container order-1 lg:order-2">
              <StepLabel n={2} htmlFor="date-time">Showtimes</StepLabel>
              <div className="flex flex-col gap-2 @sm:flex-row">
                <input
                  id="date-time"
                  type="datetime-local"
                  min={nowLocalInput()}
                  value={dateTimeInput}
                  onChange={(e) => { setDateTimeInput(e.target.value); setInputError(''); }}
                  aria-describedby={inputError ? 'time-error' : undefined}
                  aria-invalid={Boolean(inputError)}
                  className={`${fieldClass} w-full min-w-0 @sm:flex-1`}
                />
                <button type="button" onClick={addTime} className="btn-ghost h-11 shrink-0 px-5 text-sm">Add time</button>
              </div>
              {inputError && <p id="time-error" role="alert" className="mt-2 text-xs text-red-300">{inputError}</p>}

              {dates.length === 0 ? (
                <p className="mt-4 text-xs text-zinc-500">No showtimes yet. Added times are grouped by day here.</p>
              ) : (
                <ul className="mt-5 space-y-4">
                  {dates.map((date) => (
                    <li key={date}>
                      <p className="text-sm font-medium text-zinc-200">{formatDay(date)}</p>
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {selection[date].map((time) => (
                          <li key={time} className="inline-flex items-center gap-1 rounded-lg bg-white/5 py-1 pl-3 pr-1 text-sm tabular-nums text-zinc-100 ring-1 ring-inset ring-white/10">
                            {formatTime(time)}
                            <button
                              type="button"
                              onClick={() => removeTime(date, time)}
                              aria-label={`Remove ${formatTime(time)} on ${formatDay(date)}`}
                              className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-100"
                            >
                              <X size={14} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
};

export default AddShow;
