import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowsClockwise, Armchair, CalendarPlus, ChartLineUp, Receipt, Ticket, Users } from '@phosphor-icons/react';
import Title from '../../components/admin/Title';
import KpiCard from '../../components/admin/KpiCard';
import { OutcomesPanel, RecentBookingsPanel, TopMoviesPanel, UpcomingShowsPanel } from '../../components/admin/dashboardPanels';
import { EmptyState, ErrorState, Panel, Segmented, Skeleton } from '../../components/admin/ui';
import useAdminResource from '../../components/admin/useAdminResource';
import usePrefersReducedMotion from '../../components/admin/usePrefersReducedMotion';
import {
  SEATS_PER_SHOW,
  averageOccupancy,
  bookingsInWindow,
  buildDailySeries,
  formatMoney,
  formatNumber,
  formatPercent,
  occupancyOf,
  percentChange,
  periodTotals,
  statusBreakdown,
} from '../../lib/adminAnalytics';

// The chart library is only needed here, so it loads on demand instead of weighing down the main bundle.
const lazyChart = (name) => lazy(() => import('../../components/admin/charts').then((m) => ({ default: m[name] })));
const RevenueChart = lazyChart('RevenueChart');
const BookingsChart = lazyChart('BookingsChart');
const Sparkline = lazyChart('Sparkline');

const RANGES = [
  { value: 7, label: '7D', long: 'last 7 days' },
  { value: 30, label: '30D', long: 'last 30 days' },
  { value: 90, label: '90D', long: 'last 90 days' },
];

const ChartFallback = () => <Skeleton role="status" aria-label="Loading chart" className="h-60 w-full flex-1" />;

const peakOf = (series, field) => series.reduce((best, row) => (row[field] > best[field] ? row : best), series[0]);

const ChartPanel = ({ title, description, status, error, onRetry, isEmpty, empty, children }) => (
  <Panel title={title} description={description} className="lg:col-span-2">
    {status === 'error' ? (
      <ErrorState compact title="Could not load bookings" message={error} onRetry={onRetry} />
    ) : status === 'loading' ? (
      <ChartFallback />
    ) : isEmpty ? (
      empty
    ) : (
      <Suspense fallback={<ChartFallback />}>{children}</Suspense>
    )}
  </Panel>
);

const DashBoard = () => {
  const currency = import.meta.env.VITE_CURRENCY ?? '';
  const reduced = usePrefersReducedMotion();
  const [days, setDays] = useState(30);
  const range = RANGES.find((r) => r.value === days);

  const dashboard = useAdminResource('/api/admin/dashboard');
  const bookingsRes = useAdminResource('/api/admin/all-bookings');

  const totals = dashboard.data?.dashboardData;
  const bookings = useMemo(() => bookingsRes.data?.bookings ?? [], [bookingsRes.data]);
  const shows = useMemo(() => totals?.activeShows ?? [], [totals]);

  const series = useMemo(() => buildDailySeries(bookings, days), [bookings, days]);
  const { current, previous } = useMemo(() => periodTotals(bookings, days), [bookings, days]);
  const windowed = useMemo(() => bookingsInWindow(bookings, days), [bookings, days]);
  const breakdown = useMemo(() => statusBreakdown(windowed), [windowed]);

  const avgFill = averageOccupancy(shows);
  const seatsSold = shows.reduce((sum, show) => sum + occupancyOf(show).sold, 0);

  const bStatus = bookingsRes.status === 'loading' && !bookingsRes.data ? 'loading' : bookingsRes.status === 'error' && !bookingsRes.data ? 'error' : 'success';
  const dStatus = dashboard.status === 'loading' && !dashboard.data ? 'loading' : dashboard.status === 'error' && !dashboard.data ? 'error' : 'success';

  const refreshing = bookingsRes.isRefreshing || dashboard.isRefreshing;
  const reload = () => { dashboard.reload(); bookingsRes.reload(); };

  const revenueSummary = series.length
    ? (() => {
        const peak = peakOf(series, 'revenue');
        return `Revenue per day, ${range.long}. Total ${formatMoney(current.revenue, currency)}. Highest day ${peak.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${formatMoney(peak.revenue, currency)}.`;
      })()
    : '';
  const bookingsSummary = series.length
    ? (() => {
        const peak = peakOf(series, 'bookings');
        return `Confirmed bookings per day, ${range.long}. Total ${formatNumber(current.bookings)}. Busiest day ${peak.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} with ${formatNumber(peak.bookings)}.`;
      })()
    : '';

  // Both endpoints failed with nothing cached: one clear error instead of a page of broken panels.
  if (bStatus === 'error' && dStatus === 'error') {
    return (
      <div className="space-y-6">
        <Title title="Dashboard" description="Sales, seat fill and activity across your shows." />
        <ErrorState
          title="Could not load the dashboard"
          message={bookingsRes.error || dashboard.error}
          onRetry={reload}
        />
      </div>
    );
  }

  const noData = bStatus === 'success' && dStatus === 'success' && bookings.length === 0 && shows.length === 0;
  const sparkColor = '#f84565';
  const spark = (field, color) => (
    <Suspense fallback={<div className="h-8 w-20" />}>
      <Sparkline values={series.map((row) => row[field])} color={color} reduced={reduced} />
    </Suspense>
  );

  return (
    <div className="space-y-6">
      <Title
        title="Dashboard"
        description={`Sales, seat fill and activity across your shows. Showing the ${range.long}.`}
        actions={
          <>
            <Segmented
              label="Time range"
              value={days}
              onChange={setDays}
              options={RANGES.map(({ value, label }) => ({ value, label }))}
            />
            <button
              type="button"
              onClick={reload}
              disabled={refreshing}
              aria-label="Refresh data"
              title="Refresh data"
              className="btn-ghost h-10 w-10 shrink-0 disabled:opacity-60"
            >
              <ArrowsClockwise size={16} className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
            </button>
          </>
        }
      />

      {noData && (
        <EmptyState
          icon={ChartLineUp}
          title="Nothing to analyze yet"
          description="Once you schedule shows and people book seats, revenue, bookings and seat fill will show up here."
          action={
            <Link to="/admin/add-shows" className="btn-primary mt-1 h-10 px-5 text-sm">
              <CalendarPlus size={16} aria-hidden="true" />
              Add your first show
            </Link>
          }
        />
      )}

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiCard
          label="Revenue"
          icon={Receipt}
          loading={bStatus === 'loading'}
          value={bStatus === 'error' ? 'n/a' : formatMoney(current.revenue, currency)}
          spark={bStatus === 'success' && current.revenue > 0 ? spark('revenue', sparkColor) : null}
          hasDelta={bStatus === 'success'}
          change={percentChange(current.revenue, previous.revenue)}
          current={current.revenue}
          deltaNote={`vs prev ${days}d`}
          sub={bStatus === 'error' ? 'Could not load' : undefined}
          note={totals ? `${formatMoney(totals.totalRevenue, currency)} all time` : undefined}
        />
        <KpiCard
          label="Confirmed bookings"
          icon={Ticket}
          loading={bStatus === 'loading'}
          value={bStatus === 'error' ? 'n/a' : formatNumber(current.bookings)}
          spark={bStatus === 'success' && current.bookings > 0 ? spark('bookings', '#a1a1aa') : null}
          hasDelta={bStatus === 'success'}
          change={percentChange(current.bookings, previous.bookings)}
          current={current.bookings}
          deltaNote={`vs prev ${days}d`}
          sub={bStatus === 'error' ? 'Could not load' : undefined}
          note={totals ? `${formatNumber(totals.totalBooking ?? totals.totalBookings ?? 0)} all time` : undefined}
        />
        <KpiCard
          label="Seat fill, upcoming"
          icon={Armchair}
          loading={dStatus === 'loading'}
          value={dStatus === 'error' ? 'n/a' : avgFill === null ? 'No shows' : formatPercent(avgFill)}
          sub={dStatus === 'error' ? 'Could not load' : `${formatNumber(shows.length)} upcoming ${shows.length === 1 ? 'show' : 'shows'}`}
          note={shows.length ? `${formatNumber(seatsSold)} of ${formatNumber(shows.length * SEATS_PER_SHOW)} seats sold` : undefined}
        />
        <KpiCard
          label="Users"
          icon={Users}
          loading={dStatus === 'loading'}
          value={dStatus === 'error' ? 'n/a' : formatNumber(totals?.totalUser ?? 0)}
          sub={dStatus === 'error' ? 'Could not load' : 'Registered accounts'}
        />
      </section>

      {!noData && (
        <div className="grid gap-4 lg:grid-cols-3">
          <ChartPanel
            title="Revenue"
            description={`Confirmed bookings per day, ${range.long}`}
            status={bStatus}
            error={bookingsRes.error}
            onRetry={bookingsRes.reload}
            isEmpty={current.revenue === 0}
            empty={<EmptyState compact icon={ChartLineUp} title="No revenue in this period" description="Try a longer range, or wait for the first confirmed booking." />}
          >
            <RevenueChart series={series} currency={currency} reduced={reduced} summary={revenueSummary} />
          </ChartPanel>
          <TopMoviesPanel
            bookings={windowed}
            status={bStatus}
            error={bookingsRes.error}
            onRetry={bookingsRes.reload}
            currency={currency}
            rangeLabel={range.long}
          />

          <ChartPanel
            title="Bookings"
            description={`Confirmed bookings per day, ${range.long}`}
            status={bStatus}
            error={bookingsRes.error}
            onRetry={bookingsRes.reload}
            isEmpty={current.bookings === 0}
            empty={<EmptyState compact icon={Ticket} title="No confirmed bookings in this period" description="Pending and abandoned bookings are counted under outcomes." />}
          >
            <BookingsChart series={series} reduced={reduced} summary={bookingsSummary} />
          </ChartPanel>
          <OutcomesPanel
            breakdown={breakdown}
            total={windowed.length}
            status={bStatus}
            error={bookingsRes.error}
            onRetry={bookingsRes.reload}
            rangeLabel={range.long}
          />

          <div className="lg:col-span-2">
            <UpcomingShowsPanel
              shows={shows}
              status={dStatus}
              error={dashboard.error}
              onRetry={dashboard.reload}
              currency={currency}
            />
          </div>
          <RecentBookingsPanel
            bookings={bookings}
            status={bStatus}
            error={bookingsRes.error}
            onRetry={bookingsRes.reload}
            currency={currency}
          />
        </div>
      )}
    </div>
  );
};

export default DashBoard;
