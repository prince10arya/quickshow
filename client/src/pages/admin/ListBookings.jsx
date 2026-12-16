import { useMemo, useState } from 'react';
import { Ticket } from '@phosphor-icons/react';
import Title from '../../components/admin/Title';
import { Pagination, SearchInput } from '../../components/admin/TableBits';
import { Avatar, EmptyState, ErrorState, Skeleton, StatusBadge } from '../../components/admin/ui';
import useAdminResource from '../../components/admin/useAdminResource';
import {
  amountOf,
  formatMoney,
  formatNumber,
  isConfirmed,
  paginate,
  seatsOf,
  shortDateTime,
  statusBreakdown,
  timeAgo,
} from '../../lib/adminAnalytics';

const PAGE_SIZE = 10;

const SeatChips = ({ seats, max = 4 }) => {
  if (seats.length === 0) return <span className="text-zinc-500">None</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {seats.slice(0, max).map((seat) => (
        <span key={seat} className="rounded-md bg-white/5 px-1.5 py-0.5 text-xs tabular-nums text-zinc-300 ring-1 ring-inset ring-white/10">{seat}</span>
      ))}
      {seats.length > max && <span className="px-1 py-0.5 text-xs text-zinc-500">+{seats.length - max}</span>}
    </span>
  );
};

const selectClass =
  'h-10 w-full cursor-pointer rounded-lg border border-white/10 bg-zinc-900 px-3 text-sm text-zinc-100 outline-none transition-colors focus:border-primary/60 sm:w-auto';

const ListBookings = () => {
  const currency = import.meta.env.VITE_CURRENCY ?? '';
  const { data, status, error, reload } = useAdminResource('/api/admin/all-bookings');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const bookings = useMemo(() => data?.bookings ?? [], [data]);
  const breakdown = useMemo(() => statusBreakdown(bookings), [bookings]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (!q) return true;
      return [b.user?.name, b.user?.email, b.show?.movie?.title].some((field) => (field ?? '').toLowerCase().includes(q));
    });
  }, [bookings, query, statusFilter]);

  const { page: current, pageCount, rows } = paginate(filtered, page, PAGE_SIZE);
  const confirmedRevenue = useMemo(() => filtered.filter(isConfirmed).reduce((sum, b) => sum + amountOf(b), 0), [filtered]);

  const loading = status === 'loading' && !data;
  const failed = status === 'error' && !data;
  const now = new Date();

  return (
    <div className="space-y-6">
      <Title title="Bookings" description="Every booking across all shows, newest first." />

      {failed ? (
        <ErrorState title="Could not load bookings" message={error} onRetry={reload} />
      ) : !loading && bookings.length === 0 ? (
        <EmptyState icon={Ticket} title="No bookings yet" description="Bookings appear here as soon as someone reserves seats." />
      ) : (
        <section className="rounded-2xl border border-white/10 bg-zinc-900/60">
          <div className="flex flex-col gap-3 border-b border-white/10 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:px-5">
            <SearchInput
              value={query}
              onChange={(v) => { setQuery(v); setPage(1); }}
              label="Search bookings by customer or movie"
              placeholder="Search customer or movie"
            />
            <label className="block">
              <span className="sr-only">Filter by status</span>
              <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className={selectClass}>
                <option value="ALL">All statuses ({bookings.length})</option>
                {breakdown.map((row) => (
                  <option key={row.status} value={row.status}>{row.label} ({row.count})</option>
                ))}
              </select>
            </label>
            {!loading && (
              <p className="text-xs text-zinc-500 sm:ml-auto">
                {formatNumber(filtered.length)} {filtered.length === 1 ? 'booking' : 'bookings'} · {formatMoney(confirmedRevenue, currency)} confirmed
              </p>
            )}
          </div>

          {loading ? (
            <div role="status" aria-label="Loading bookings" className="space-y-3 p-4">
              {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-4">
              <EmptyState
                compact
                icon={Ticket}
                title="No bookings match these filters"
                description="Try a different search or status."
                action={
                  <button type="button" className="btn-ghost mt-1 h-9 px-4 text-xs" onClick={() => { setQuery(''); setStatusFilter('ALL'); setPage(1); }}>
                    Clear filters
                  </button>
                }
              />
            </div>
          ) : (
            <>
              <table className="hidden w-full table-fixed md:table">
                <caption className="sr-only">Bookings</caption>
                <thead>
                  <tr className="border-b border-white/10 text-left text-xs font-medium text-zinc-500">
                    <th scope="col" className="w-[24%] px-5 py-3 font-medium">Customer</th>
                    <th scope="col" className="w-[28%] px-3 py-3 font-medium">Movie and showtime</th>
                    <th scope="col" className="w-[19%] px-3 py-3 font-medium">Seats</th>
                    <th scope="col" className="w-[13%] px-3 py-3 text-right font-medium">Amount</th>
                    <th scope="col" className="w-[16%] px-5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm">
                  {rows.map((b) => {
                    const seats = seatsOf(b);
                    return (
                      <tr key={b._id} className="align-top transition-colors hover:bg-white/[0.03]">
                        <td className="px-5 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <Avatar name={b.user?.name} image={b.user?.image} />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-zinc-100" title={b.user?.name}>{b.user?.name || 'Unknown user'}</p>
                              <p className="truncate text-xs text-zinc-500" title={b.user?.email}>{b.user?.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <p className="truncate text-zinc-100" title={b.show?.movie?.title}>{b.show?.movie?.title ?? 'Unknown movie'}</p>
                          <p className="truncate text-xs text-zinc-500">{shortDateTime(b.show?.showDateTime)}</p>
                        </td>
                        <td className="px-3 py-3"><SeatChips seats={seats} /></td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums text-zinc-100">{formatMoney(b.amount, currency)}</td>
                        <td className="px-5 py-3">
                          <StatusBadge status={b.status} />
                          <p className="mt-1 text-xs text-zinc-500">{timeAgo(b.createdAt, now)}</p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <ul className="divide-y divide-white/5 md:hidden">
                {rows.map((b) => {
                  const seats = seatsOf(b);
                  return (
                    <li key={b._id} className="space-y-2.5 p-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={b.user?.name} image={b.user?.image} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-zinc-100">{b.user?.name || 'Unknown user'}</p>
                          <p className="truncate text-xs text-zinc-500">{b.user?.email}</p>
                        </div>
                        <p className="shrink-0 text-sm font-semibold tabular-nums text-zinc-50">{formatMoney(b.amount, currency)}</p>
                      </div>
                      <div>
                        <p className="truncate text-sm text-zinc-200">{b.show?.movie?.title ?? 'Unknown movie'}</p>
                        <p className="text-xs text-zinc-500">{shortDateTime(b.show?.showDateTime)}</p>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <SeatChips seats={seats} max={3} />
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <StatusBadge status={b.status} />
                          <span className="text-xs text-zinc-500">{timeAgo(b.createdAt, now)}</span>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <Pagination page={current} pageCount={pageCount} total={filtered.length} pageSize={PAGE_SIZE} onChange={setPage} />
            </>
          )}
        </section>
      )}
    </div>
  );
};

export default ListBookings;
