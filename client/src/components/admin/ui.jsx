// Small shared pieces for the admin area: panels, segmented control, status badge, skeletons and states.
import { ArrowsClockwise, WarningCircle } from '@phosphor-icons/react';
import { initials, statusLabel } from '../../lib/adminAnalytics';

export const Panel = ({ title, description, action, children, className = '', flush = false }) => (
  <section className={`flex min-w-0 flex-col rounded-2xl border border-white/10 bg-zinc-900/60 ${className}`}>
    {(title || action) && (
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4">
        <div className="min-w-0">
          {title && <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>}
          {description && <p className="mt-0.5 text-xs text-zinc-500">{description}</p>}
        </div>
        {action}
      </div>
    )}
    <div className={`flex flex-1 flex-col ${flush ? 'pb-2 pt-3' : 'px-5 pb-5 pt-4'}`}>{children}</div>
  </section>
);

export const Segmented = ({ label, value, onChange, options }) => (
  <div role="group" aria-label={label} className="inline-flex rounded-full border border-white/10 bg-white/5 p-0.5">
    {options.map((option) => {
      const active = option.value === value;
      return (
        <button
          key={option.value}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(option.value)}
          className={`min-h-8 cursor-pointer rounded-full px-3 text-xs font-medium transition-colors ${
            active ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          {option.label}
        </button>
      );
    })}
  </div>
);

const BADGE_TONES = {
  CONFIRMED: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/20',
  PENDING: 'bg-amber-500/10 text-amber-300 ring-amber-500/20',
  PAYMENT_PENDING: 'bg-amber-500/10 text-amber-300 ring-amber-500/20',
  FAILED: 'bg-red-500/10 text-red-300 ring-red-500/20',
};
const BADGE_NEUTRAL = 'bg-white/5 text-zinc-300 ring-white/10';

export const StatusBadge = ({ status }) => (
  <span
    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
      BADGE_TONES[status] ?? BADGE_NEUTRAL
    }`}
  >
    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
    {statusLabel(status)}
  </span>
);

export const Skeleton = ({ className = '' }) => (
  <div aria-hidden="true" className={`animate-pulse rounded-lg bg-white/[0.08] motion-reduce:animate-none ${className}`} />
);

/** Error block with a retry button. `compact` fits inside a panel, otherwise it is a full-width card. */
export const ErrorState = ({ title = 'Could not load this data', message, onRetry, compact = false }) => (
  <div
    role="alert"
    className={`flex flex-col items-center justify-center text-center ${
      compact ? 'min-h-40 gap-2 py-6' : 'min-h-64 gap-3 rounded-2xl border border-white/10 bg-zinc-900/60 px-6 py-10'
    }`}
  >
    <WarningCircle size={compact ? 24 : 28} className="text-zinc-400" aria-hidden="true" />
    <div>
      <p className="text-sm font-medium text-zinc-100">{title}</p>
      {message && <p className="mx-auto mt-1 max-w-sm text-xs text-zinc-500">{message}</p>}
    </div>
    {onRetry && (
      <button type="button" onClick={onRetry} className="btn-ghost mt-1 h-9 px-4 text-xs">
        <ArrowsClockwise size={14} aria-hidden="true" />
        Try again
      </button>
    )}
  </div>
);

/** Empty block. `Icon` is a Phosphor icon component, `action` any node (usually a link or button). */
export const EmptyState = ({ icon: Icon, title, description, action, compact = false }) => (
  <div
    className={`flex flex-col items-center justify-center text-center ${
      compact ? 'min-h-40 gap-2 py-6' : 'min-h-64 gap-3 rounded-2xl border border-dashed border-white/10 px-6 py-10'
    }`}
  >
    {Icon && (
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/5 ring-1 ring-white/10">
        <Icon size={22} className="text-zinc-400" aria-hidden="true" />
      </span>
    )}
    <div>
      <p className="text-sm font-medium text-zinc-100">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-sm text-xs text-zinc-500">{description}</p>}
    </div>
    {action}
  </div>
);

export const Avatar = ({ name, image, className = 'h-8 w-8 text-[11px]' }) => (
  <span
    aria-hidden="true"
    className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-zinc-800 font-semibold text-zinc-300 ring-1 ring-white/10 ${className}`}
  >
    {initials(name)}
    {image && (
      <img
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        onError={(e) => { e.currentTarget.style.display = 'none'; }}
        className="absolute inset-0 h-full w-full object-cover"
      />
    )}
  </span>
);
