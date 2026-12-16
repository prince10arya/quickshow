import { ArrowDownRight, ArrowUpRight, Minus } from '@phosphor-icons/react';
import { formatPercent } from '../../lib/adminAnalytics';
import { Skeleton } from './ui';

export const Delta = ({ change, current }) => {
  if (change === null || change === undefined) {
    return <span className="text-xs text-zinc-500">{current > 0 ? 'New this period' : 'No prior data'}</span>;
  }
  const flat = Math.abs(change) < 0.05;
  const up = change > 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  const tone = flat ? 'text-zinc-400' : up ? 'text-emerald-400' : 'text-red-400';
  return (
      <span className={`inline-flex items-center gap-0.5 text-xs font-medium tabular-nums ${tone}`}>
        <Icon size={12} weight="bold" aria-hidden="true" />
        <span className="sr-only">{flat ? 'Unchanged' : up ? 'Up' : 'Down'} </span>
        {flat ? '0%' : formatPercent(Math.abs(change), Math.abs(change) < 10 ? 1 : 0)}
      </span>
  );
};

/** KPI tile: label, value, optional sparkline, a delta line and a secondary line. */
const KpiCard = ({ label, icon, value, spark, hasDelta = false, change, current, deltaNote, sub, note, loading }) => {
  const Icon = icon;
  return (
  <div className="min-w-0 rounded-2xl border border-white/10 bg-zinc-900/60 p-4">
    <div className="flex items-center justify-between gap-2">
      <p className="truncate text-xs font-medium text-zinc-400">{label}</p>
      <Icon size={16} className="shrink-0 text-zinc-500" aria-hidden="true" />
    </div>
    {loading ? (
      <div className="mt-3 space-y-2">
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-3 w-20" />
      </div>
    ) : (
      <>
        <div className="mt-2 flex items-end justify-between gap-2">
          <p className="min-w-0 truncate text-2xl font-semibold tabular-nums tracking-tight text-zinc-50">{value}</p>
          {spark && <div className="hidden shrink-0 sm:block">{spark}</div>}
        </div>
        <div className="mt-1 flex min-h-5 items-center gap-1.5">
          {hasDelta ? (
            <>
              <Delta change={change} current={current} />
              {change !== null && change !== undefined && <span className="truncate text-xs text-zinc-500">{deltaNote}</span>}
            </>
          ) : (
            <span className="truncate text-xs text-zinc-500">{sub}</span>
          )}
        </div>
        {note && <p className="mt-0.5 truncate text-xs text-zinc-500">{note}</p>}
      </>
    )}
  </div>
  );
};

export default KpiCard;
