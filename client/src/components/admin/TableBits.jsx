import { CaretLeft, CaretRight, MagnifyingGlass, X } from '@phosphor-icons/react';

export const SearchInput = ({ value, onChange, label, placeholder }) => (
  <label className="relative block w-full sm:max-w-xs">
    <span className="sr-only">{label}</span>
    <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="h-10 w-full rounded-lg border border-white/10 bg-white/5 pl-9 pr-9 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus:border-primary/60 [&::-webkit-search-cancel-button]:hidden"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        aria-label="Clear search"
        className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-zinc-500 hover:text-zinc-100"
      >
        <X size={14} aria-hidden="true" />
      </button>
    )}
  </label>
);

export const Pagination = ({ page, pageCount, total, pageSize, onChange }) => {
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const btn = 'btn-ghost h-9 w-9 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white/5';
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-3 sm:px-5">
      <p className="text-xs text-zinc-500">
        {from}-{to} of {total}
      </p>
      <div className="flex items-center gap-2">
        <span className="text-xs tabular-nums text-zinc-400">Page {page} of {pageCount}</span>
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
          <CaretLeft size={14} aria-hidden="true" />
        </button>
        <button type="button" className={btn} disabled={page >= pageCount} onClick={() => onChange(page + 1)} aria-label="Next page">
          <CaretRight size={14} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
};
