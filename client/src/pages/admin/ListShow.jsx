import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, FilmSlate, Plus } from '@phosphor-icons/react';
import Title from '../../components/admin/Title';
import FillBar from '../../components/admin/FillBar';
import Poster from '../../components/admin/Poster';
import { Pagination, SearchInput } from '../../components/admin/TableBits';
import { EmptyState, ErrorState, Skeleton } from '../../components/admin/ui';
import useAdminResource from '../../components/admin/useAdminResource';
import { formatMoney, formatNumber, occupancyOf, paginate, shortDateTime, startsSoonLabel } from '../../lib/adminAnalytics';

const PAGE_SIZE = 10;

const AddShowButton = () => (
  <Link to="/admin/add-shows" className="btn-primary h-10 px-5 text-sm">
    <Plus size={16} weight="bold" aria-hidden="true" />
    Add show
  </Link>
);

const TableSkeleton = () => (
  <div role="status" aria-label="Loading shows" className="space-y-3 p-4">
    {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
  </div>
);

const ListShow = () => {
  const currency = import.meta.env.VITE_CURRENCY ?? '';
  const { data, status, error, reload } = useAdminResource('/api/admin/all-shows');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const shows = useMemo(() => data?.shows ?? [], [data]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? shows.filter((show) => (show.movie?.title ?? '').toLowerCase().includes(q)) : shows;
  }, [shows, query]);
  const { page: current, pageCount, rows } = paginate(filtered, page, PAGE_SIZE);

  const totals = useMemo(
    () => shows.reduce((acc, show) => {
      const { sold } = occupancyOf(show);
      return { sold: acc.sold + sold, earnings: acc.earnings + sold * (Number(show.showPrice) || 0) };
    }, { sold: 0, earnings: 0 }),
    [shows],
  );

  const loading = status === 'loading' && !data;
  const failed = status === 'error' && !data;
  const now = new Date();

  return (
    <div className="space-y-6">
      <Title
        title="Shows"
        description="Upcoming showtimes and how they are selling. Past shows are not listed."
        actions={<AddShowButton />}
      />

      {failed ? (
        <ErrorState title="Could not load shows" message={error} onRetry={reload} />
      ) : !loading && shows.length === 0 ? (
        <EmptyState
          icon={CalendarPlus}
          title="No upcoming shows"
          description="Schedule a show to let people book seats."
          action={<Link to="/admin/add-shows" className="btn-primary mt-1 h-10 px-5 text-sm">Add a show</Link>}
        />
      ) : (
        <section className="rounded-2xl border border-white/10 bg-zinc-900/60">
          <div className="flex flex-col gap-3 border-b border-white/10 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <SearchInput value={query} onChange={(v) => { setQuery(v); setPage(1); }} label="Search shows by movie" placeholder="Search by movie" />
            {!loading && (
              <p className="text-xs text-zinc-500">
                {formatNumber(shows.length)} upcoming · {formatNumber(totals.sold)} seats sold · {formatMoney(totals.earnings, currency)} earned so far
              </p>
            )}
          </div>

          {loading ? (
            <TableSkeleton />
          ) : filtered.length === 0 ? (
            <div className="p-4">
              <EmptyState compact icon={FilmSlate} title={`No shows match "${query.trim()}"`} description="Check the spelling or clear the search." />
            </div>
          ) : (
            <>
              {/* md and up: table */}
              <table className="hidden w-full table-fixed md:table">
                <caption className="sr-only">Upcoming shows</caption>
                <thead>
                  <tr className="border-b border-white/10 text-left text-xs font-medium text-zinc-500">
                    <th scope="col" className="w-[34%] px-5 py-3 font-medium">Movie</th>
                    <th scope="col" className="w-[22%] px-3 py-3 font-medium">Showtime</th>
                    <th scope="col" className="w-[11%] px-3 py-3 font-medium">Price</th>
                    <th scope="col" className="w-[21%] px-3 py-3 font-medium">Seats sold</th>
                    <th scope="col" className="w-[12%] px-5 py-3 text-right font-medium">Earned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm">
                  {rows.map((show) => {
                    const occ = occupancyOf(show);
                    const soon = startsSoonLabel(show.showDateTime, now);
                    return (
                      <tr key={show._id} className="transition-colors hover:bg-white/[0.03]">
                        <td className="px-5 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <Poster src={show.movie?.poster_path} title={show.movie?.title} className="h-12 w-8" />
                            <span className="truncate font-medium text-zinc-100" title={show.movie?.title}>{show.movie?.title ?? 'Unknown movie'}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-zinc-300">
                          <span className="block truncate">{shortDateTime(show.showDateTime)}</span>
                          {soon && <span className="mt-0.5 block text-xs text-zinc-500">{soon}</span>}
                        </td>
                        <td className="px-3 py-3 tabular-nums text-zinc-300">{formatMoney(show.showPrice, currency)}</td>
                        <td className="px-3 py-3">
                          <div className="mb-1 flex items-baseline justify-between text-xs">
                            <span className="tabular-nums text-zinc-300">{occ.sold}/{occ.capacity}</span>
                            <span className="tabular-nums text-zinc-500">{Math.round(occ.pct)}%</span>
                          </div>
                          <FillBar sold={occ.sold} capacity={occ.capacity} pct={occ.pct} />
                        </td>
                        <td className="px-5 py-3 text-right font-medium tabular-nums text-zinc-100">
                          {formatMoney(occ.sold * (Number(show.showPrice) || 0), currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* Below md: one card per show, no horizontal scrolling */}
              <ul className="divide-y divide-white/5 md:hidden">
                {rows.map((show) => {
                  const occ = occupancyOf(show);
                  const soon = startsSoonLabel(show.showDateTime, now);
                  return (
                    <li key={show._id} className="space-y-3 p-4">
                      <div className="flex items-start gap-3">
                        <Poster src={show.movie?.poster_path} title={show.movie?.title} className="h-14 w-10" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-zinc-100">{show.movie?.title ?? 'Unknown movie'}</p>
                          <p className="mt-0.5 text-xs text-zinc-400">{shortDateTime(show.showDateTime)}</p>
                          <p className="mt-0.5 text-xs text-zinc-500">
                            {formatMoney(show.showPrice, currency)} per seat{soon ? ` · ${soon}` : ''}
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-semibold tabular-nums text-zinc-50">
                          {formatMoney(occ.sold * (Number(show.showPrice) || 0), currency)}
                        </p>
                      </div>
                      <div>
                        <div className="mb-1 flex items-baseline justify-between text-xs">
                          <span className="tabular-nums text-zinc-300">{occ.sold}/{occ.capacity} seats sold</span>
                          <span className="tabular-nums text-zinc-500">{Math.round(occ.pct)}%</span>
                        </div>
                        <FillBar sold={occ.sold} capacity={occ.capacity} pct={occ.pct} />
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

export default ListShow;
