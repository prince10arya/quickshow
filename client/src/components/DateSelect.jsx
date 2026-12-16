// Horizontal strip of show dates. Presentational: the parent owns the selection.
const DateSelect = ({ dates, selected, onSelect }) => (
  <div role="group" aria-label="Show dates" className="no-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
    {dates.map((date) => {
      const d = new Date(date);
      const active = selected === date;
      return (
        <button
          key={date}
          type="button"
          onClick={() => onSelect(date)}
          aria-pressed={active}
          className={`flex h-20 w-16 shrink-0 flex-col items-center justify-center rounded-xl border text-sm transition-colors ${
            active
              ? 'border-primary bg-primary text-white'
              : 'border-white/10 bg-zinc-950/40 text-zinc-300 hover:border-white/30 hover:text-white'
          }`}
        >
          <span className={`text-[11px] uppercase tracking-wide ${active ? 'text-white/80' : 'text-zinc-500'}`}>
            {d.toLocaleDateString('en-US', { weekday: 'short' })}
          </span>
          <span className="text-xl font-semibold leading-tight">{d.getDate()}</span>
          <span className={`text-[11px] ${active ? 'text-white/80' : 'text-zinc-500'}`}>
            {d.toLocaleDateString('en-US', { month: 'short' })}
          </span>
        </button>
      );
    })}
  </div>
);

export default DateSelect;
