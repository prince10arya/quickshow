import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarPlus, Ticket, TrendUp } from '@phosphor-icons/react';
import {
  formatMoney,
  formatNumber,
  occupancyOf,
  seatsOf,
  shortDateTime,
  startsSoonLabel,
  timeAgo,
  topMovies,
} from '../../lib/adminAnalytics';
import FillBar from './FillBar';
import Poster from './Poster';
import { Avatar, EmptyState, ErrorState, Panel, Segmented, Skeleton, StatusBadge } from './ui';

const ViewAll = ({ to, children }) => (
  <Link to={to} className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100">
    {children}
    <ArrowRight size={12} aria-hidden="true" />
  </Link>
);

const ListSkeleton = ({ rows = 4 }) => (
  <div role="status" aria-label="Loading" className="space-y-3">
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
  </div>
);

export const TopMoviesPanel = ({ bookings, status, error, onRetry, currency, rangeLabel }) => {
  const [by, setBy] = useState('revenue');
  const rows = topMovies(bookings ?? [], { by, limit: 5 });
  const max = rows[0]?.[by] || 1;

  return (
    <Panel
      title="Top movies"
      description={`Confirmed bookings, ${rangeLabel}`}
      action={
        <Segmented
          label="Rank movies by"
          value={by}
          onChange={setBy}
          options={[{ value: 'revenue', label: 'Revenue' }, { value: 'bookings', label: 'Bookings' }]}
        />
      }
    >
      {status === 'error' ? (
        <ErrorState compact title="Could not load bookings" message={error} onRetry={onRetry} />
      ) : status === 'loading' ? (
        <ListSkeleton rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState compact icon={TrendUp} title="No sales in this period" description="Movies appear here once they have confirmed bookings." />
      ) : (
        <ol className="space-y-4">
          {rows.map((movie, i) => (
            <li key={movie.id} className="flex items-center gap-3">
              <span className="w-4 text-center text-xs tabular-nums text-zinc-500">{i + 1}</span>
              <Poster src={movie.poster} title={movie.title} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="truncate text-sm font-medium text-zinc-100" title={movie.title}>{movie.title}</p>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-zinc-50">
                    {by === 'revenue' ? formatMoney(movie.revenue, currency) : formatNumber(movie.bookings)}
                  </p>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                  <div
                    className={`h-full rounded-full ${i === 0 ? 'bg-primary' : 'bg-zinc-500'}`}
                    style={{ width: `${Math.max(3, (movie[by] / max) * 100)}%` }}
                  />
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  {by === 'revenue'
                    ? `${formatNumber(movie.bookings)} ${movie.bookings === 1 ? 'booking' : 'bookings'}`
                    : formatMoney(movie.revenue, currency)}
                  {' · '}
                  {formatNumber(movie.seats)} {movie.seats === 1 ? 'seat' : 'seats'}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
};

// Confirmed gets the accent; the other outcomes are neutral shades, labelled in the legend.
const OUTCOME_COLORS = ['bg-primary', 'bg-zinc-300', 'bg-zinc-400', 'bg-zinc-500', 'bg-zinc-600', 'bg-zinc-700', 'bg-zinc-800'];

export const OutcomesPanel = ({ breakdown, total, status, error, onRetry, rangeLabel }) => {
  const confirmed = breakdown.find((row) => row.status === 'CONFIRMED')?.count ?? 0;
  const rate = total > 0 ? (confirmed / total) * 100 : 0;

  return (
    <Panel title="Booking outcomes" description={`All bookings started, ${rangeLabel}`}>
      {status === 'error' ? (
        <ErrorState compact title="Could not load bookings" message={error} onRetry={onRetry} />
      ) : status === 'loading' ? (
        <ListSkeleton rows={4} />
      ) : total === 0 ? (
        <EmptyState compact icon={Ticket} title="No bookings in this period" description="Started, paid and abandoned bookings show up here." />
      ) : (
        <>
          <p className="text-3xl font-semibold tabular-nums tracking-tight text-zinc-50">
            {Number(rate.toFixed(1))}%
            <span className="ml-2 text-xs font-normal text-zinc-500">paid of {formatNumber(total)}</span>
          </p>
          <div
            role="img"
            aria-label={breakdown.map((row) => `${row.label} ${row.count}`).join(', ')}
            className="mt-4 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full"
          >
            {breakdown.map((row, i) => (
              <span key={row.status} className={`h-full ${OUTCOME_COLORS[Math.min(i, OUTCOME_COLORS.length - 1)]}`} style={{ width: `${(row.count / total) * 100}%` }} />
            ))}
          </div>
          <ul className="mt-4 space-y-2.5">
            {breakdown.map((row, i) => (
              <li key={row.status} className="flex items-center gap-2.5 text-sm">
                <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${OUTCOME_COLORS[Math.min(i, OUTCOME_COLORS.length - 1)]}`} />
                <span className="min-w-0 flex-1 truncate text-zinc-300">{row.label}</span>
                <span className="tabular-nums text-zinc-100">{formatNumber(row.count)}</span>
                <span className="w-10 text-right text-xs tabular-nums text-zinc-500">{Math.round((row.count / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
};

export const UpcomingShowsPanel = ({ shows, status, error, onRetry, currency }) => {
  const rows = (shows ?? []).slice(0, 6);
  const now = new Date();

  return (
    <Panel
      title="Upcoming shows"
      description="Next showtimes and how full they are"
      action={<ViewAll to="/admin/list-shows">All shows</ViewAll>}
      flush
    >
      {status === 'error' ? (
        <div className="px-5"><ErrorState compact title="Could not load shows" message={error} onRetry={onRetry} /></div>
      ) : status === 'loading' ? (
        <div className="px-5"><ListSkeleton rows={5} /></div>
      ) : rows.length === 0 ? (
        <div className="px-5">
          <EmptyState
            compact
            icon={CalendarPlus}
            title="No upcoming shows"
            description="Schedule a show so people can book seats."
            action={<Link to="/admin/add-shows" className="btn-primary mt-1 h-9 px-4 text-xs">Add a show</Link>}
          />
        </div>
      ) : (
        <ul className="divide-y divide-white/5">
          {rows.map((show) => {
            const occ = occupancyOf(show);
            const soon = startsSoonLabel(show.showDateTime, now);
            return (
              <li key={show._id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
                <div className="flex min-w-0 items-center gap-3">
                  <Poster src={show.movie?.poster_path} title={show.movie?.title} className="h-11 w-8" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-100" title={show.movie?.title}>{show.movie?.title ?? 'Unknown movie'}</p>
                    <p className="truncate text-xs text-zinc-500">{formatMoney(show.showPrice, currency)} per seat</p>
                  </div>
                </div>
                <p className="text-right text-xs text-zinc-300 md:text-left">
                  {soon && <span className="mr-1.5 rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] font-medium text-zinc-100">{soon}</span>}
                  <span className="block pt-1 md:inline md:pt-0">{shortDateTime(show.showDateTime)}</span>
                </p>
                <div className="col-span-2 md:col-span-1">
                  <div className="mb-1 flex items-baseline justify-between text-xs">
                    <span className="tabular-nums text-zinc-300">{occ.sold}/{occ.capacity} seats</span>
                    <span className="font-semibold tabular-nums text-zinc-100">{Math.round(occ.pct)}%</span>
                  </div>
                  <FillBar sold={occ.sold} capacity={occ.capacity} pct={occ.pct} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
};

export const RecentBookingsPanel = ({ bookings, status, error, onRetry, currency }) => {
  const rows = [...(bookings ?? [])]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 6);
  const now = new Date();

  return (
    <Panel title="Recent bookings" description="Latest activity, any status" action={<ViewAll to="/admin/list-bookings">All bookings</ViewAll>}>
      {status === 'error' ? (
        <ErrorState compact title="Could not load bookings" message={error} onRetry={onRetry} />
      ) : status === 'loading' ? (
        <ListSkeleton rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState compact icon={Ticket} title="No bookings yet" description="New bookings will appear here as they come in." />
      ) : (
        <ul className="space-y-4">
          {rows.map((booking) => {
            const seats = seatsOf(booking).length;
            return (
              <li key={booking._id} className="flex items-start gap-3">
                <Avatar name={booking.user?.name} image={booking.user?.image} className="h-8 w-8 text-[11px]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-sm font-medium text-zinc-100">{booking.user?.name || booking.user?.email || 'Unknown user'}</p>
                    <p className="shrink-0 text-sm font-semibold tabular-nums text-zinc-50">{formatMoney(booking.amount, currency)}</p>
                  </div>
                  <p className="truncate text-xs text-zinc-500">
                    {booking.show?.movie?.title ?? 'Unknown movie'} · {seats} {seats === 1 ? 'seat' : 'seats'}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <StatusBadge status={booking.status} />
                    <span className="text-xs text-zinc-500">{timeAgo(booking.createdAt, now)}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
};
