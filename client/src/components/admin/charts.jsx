// Recharts wrappers for the dashboard. Loaded lazily (see DashBoard.jsx) so the chart library stays out of the main bundle.
// Palette: one accent (coral) for the primary series, zinc for everything else.
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCompact, formatMoney, formatNumber } from '../../lib/adminAnalytics';

const ACCENT = '#f84565';
const NEUTRAL = '#71717a';
const GRID = 'rgba(255,255,255,0.06)';
const TICK = { fill: '#a1a1aa', fontSize: 11 };

const shortDate = (date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const longDate = (date) => date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

const withLabels = (series) => series.map((row) => ({ ...row, label: shortDate(row.date), full: longDate(row.date) }));

const ChartTooltip = ({ active, payload, primary, secondary }) => {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-xs shadow-lg shadow-black/40">
      <p className="text-zinc-400">{row.full}</p>
      <p className="mt-1 text-sm font-semibold text-zinc-50">{primary(row)}</p>
      {secondary && <p className="mt-0.5 text-zinc-400">{secondary(row)}</p>}
    </div>
  );
};

const frame = (label, children) => (
  <div className="relative h-full min-h-60 w-full">
    <div role="img" aria-label={label} className="absolute inset-0">
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  </div>
);

export const RevenueChart = ({ series, currency, reduced, summary }) =>
  frame(
    summary,
    <AreaChart data={withLabels(series)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} accessibilityLayer={false}>
      <CartesianGrid vertical={false} stroke={GRID} />
      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={TICK} minTickGap={28} interval="preserveStartEnd" />
      <YAxis tickLine={false} axisLine={false} width={48} tick={TICK} tickFormatter={formatCompact} allowDecimals={false} />
      <Tooltip
        cursor={{ stroke: 'rgba(255,255,255,0.25)' }}
        content={
          <ChartTooltip
            primary={(row) => formatMoney(row.revenue, currency)}
            secondary={(row) => `${formatNumber(row.bookings)} ${row.bookings === 1 ? 'booking' : 'bookings'}`}
          />
        }
      />
      <Area
        type="monotone"
        dataKey="revenue"
        stroke={ACCENT}
        strokeWidth={2}
        fill={ACCENT}
        fillOpacity={0.1}
        dot={false}
        activeDot={{ r: 4, fill: ACCENT, stroke: '#09090b', strokeWidth: 2 }}
        isAnimationActive={!reduced}
      />
    </AreaChart>,
  );

export const BookingsChart = ({ series, reduced, summary }) =>
  frame(
    summary,
    <BarChart data={withLabels(series)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} accessibilityLayer={false}>
      <CartesianGrid vertical={false} stroke={GRID} />
      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={TICK} minTickGap={28} interval="preserveStartEnd" />
      <YAxis tickLine={false} axisLine={false} width={48} tick={TICK} allowDecimals={false} />
      <Tooltip
        cursor={{ fill: 'rgba(255,255,255,0.05)' }}
        content={
          <ChartTooltip
            primary={(row) => `${formatNumber(row.bookings)} ${row.bookings === 1 ? 'booking' : 'bookings'}`}
            secondary={(row) => `${formatNumber(row.seats)} ${row.seats === 1 ? 'seat' : 'seats'}`}
          />
        }
      />
      <Bar dataKey="bookings" fill={NEUTRAL} radius={[3, 3, 0, 0]} maxBarSize={20} isAnimationActive={!reduced} />
    </BarChart>,
  );

/** Tiny trend line for a KPI card. Decorative: the number next to it carries the meaning. */
export const Sparkline = ({ values, color = NEUTRAL, reduced }) => (
  <div aria-hidden="true" className="h-8 w-20">
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={values.map((v, i) => ({ i, v }))} margin={{ top: 2, right: 0, left: 0, bottom: 2 }} accessibilityLayer={false}>
        <YAxis hide domain={[0, 'dataMax']} />
        <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.5} fill={color} fillOpacity={0.12} dot={false} isAnimationActive={!reduced} />
      </AreaChart>
    </ResponsiveContainer>
  </div>
);
