import { useEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight, Clock, Plus, X } from '@phosphor-icons/react';
import {
  addDays,
  addMonths,
  formatDay,
  formatMonth,
  formatTime,
  nowTimeKey,
  parseDayKey,
  toDayKey,
  todayKey,
} from '../../lib/showtimeDates';

// Common start times. Any other time the admin adds shows up as a chip beside these.
const PRESET_TIMES = ['10:00', '12:30', '15:00', '17:30', '20:00', '22:30'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const monthStart = (key) => `${key.slice(0, 7)}-01`;

const navButton =
  'grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-700 disabled:hover:bg-transparent';

/**
 * Calendar + time chips for scheduling showtimes.
 * Controlled by the parent: `selection` is { 'YYYY-MM-DD': ['HH:mm', ...] }.
 * `minDay` is the first bookable day (today, or the movie's release day if later).
 */
const ShowtimePicker = ({ selection, minDay, onAdd, onRemove }) => {
  const today = todayKey();
  const [picked, setPicked] = useState('');
  const [viewed, setViewed] = useState('');
  const [customTime, setCustomTime] = useState('');
  const [error, setError] = useState('');
  const gridRef = useRef(null);
  const focusAfterMove = useRef(false);

  // Clamp to the allowed range so switching to a later-releasing movie moves the calendar forward.
  const activeDay = picked && picked >= minDay ? picked : minDay;
  const view = viewed && viewed >= monthStart(minDay) ? viewed : monthStart(minDay);

  useEffect(() => {
    if (!focusAfterMove.current) return;
    focusAfterMove.current = false;
    gridRef.current?.querySelector(`[data-day="${activeDay}"]`)?.focus();
  }, [activeDay, view]);

  const selectDay = (key, { focus = false } = {}) => {
    focusAfterMove.current = focus;
    setPicked(key);
    setViewed(monthStart(key));
    setError('');
  };

  const onGridKeyDown = (e) => {
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next = null;
    if (steps[e.key]) next = addDays(activeDay, steps[e.key]);
    else if (e.key === 'PageDown') next = addMonths(activeDay, 1);
    else if (e.key === 'PageUp') next = addMonths(activeDay, -1);
    else return;
    e.preventDefault();
    if (next < minDay) next = e.key === 'PageUp' ? minDay : null;
    if (next) selectDay(next, { focus: true });
  };

  const { year, monthIndex } = parseDayKey(view);
  const leadingBlanks = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const canGoBack = view > monthStart(minDay);

  const dayTimes = selection[activeDay] ?? [];
  const nowTime = nowTimeKey();
  const isPast = (time) => activeDay === today && time <= nowTime;
  const chips = [...new Set([...PRESET_TIMES, ...dayTimes])].sort();
  const scheduledDays = Object.keys(selection).sort();

  const addCustom = () => {
    if (!customTime) return setError('Pick a time first.');
    if (isPast(customTime)) return setError('That time has already passed.');
    if (dayTimes.includes(customTime)) return setError('That showtime is already added.');
    setError('');
    onAdd(activeDay, customTime);
    setCustomTime('');
  };

  return (
    <div role="group" aria-label="Showtimes" className="max-w-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-zinc-100" aria-live="polite">{formatMonth(view)}</p>
        <div className="flex gap-1">
          <button type="button" className={navButton} disabled={!canGoBack} onClick={() => setViewed(addMonths(view, -1))} aria-label="Previous month">
            <CaretLeft size={16} aria-hidden="true" />
          </button>
          <button type="button" className={navButton} onClick={() => setViewed(addMonths(view, 1))} aria-label="Next month">
            <CaretRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-7 text-center text-[11px] font-medium text-zinc-500" aria-hidden="true">
        {WEEKDAYS.map((d) => <span key={d} className="py-1">{d}</span>)}
      </div>

      <div ref={gridRef} onKeyDown={onGridKeyDown} className="grid grid-cols-7 gap-y-1">
        {Array.from({ length: leadingBlanks }, (_, i) => <span key={`blank-${i}`} aria-hidden="true" />)}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const key = toDayKey(year, monthIndex, i + 1);
          const disabled = key < minDay;
          const active = key === activeDay;
          const hasShows = (selection[key]?.length ?? 0) > 0;
          return (
            <button
              key={key}
              type="button"
              data-day={key}
              disabled={disabled}
              tabIndex={active ? 0 : -1}
              aria-pressed={active}
              aria-label={`${formatDay(key, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}${key === today ? ', today' : ''}${hasShows ? `, ${selection[key].length} showtimes` : ''}`}
              onClick={() => selectDay(key)}
              className={`relative mx-auto grid aspect-square w-full max-w-10 place-items-center rounded-lg text-sm tabular-nums outline-offset-2 transition-colors ${
                disabled
                  ? 'cursor-not-allowed text-zinc-700'
                  : active
                    ? 'cursor-pointer bg-primary font-semibold text-white'
                    : `cursor-pointer text-zinc-200 hover:bg-white/10 ${key === today ? 'ring-1 ring-inset ring-white/25' : ''}`
              }`}
            >
              {i + 1}
              {hasShows && <span aria-hidden="true" className={`absolute bottom-1 h-0.5 w-3 rounded-full ${active ? 'bg-white' : 'bg-primary'}`} />}
            </button>
          );
        })}
      </div>

      <div className="mt-5 border-t border-white/10 pt-4">
        <p className="flex items-center gap-2 text-sm font-medium text-zinc-100">
          <Clock size={16} className="text-zinc-400" aria-hidden="true" />
          {formatDay(activeDay, { weekday: 'long', month: 'short', day: 'numeric' })}
        </p>
        <ul className="mt-3 grid grid-cols-3 gap-2">
          {chips.map((time) => {
            const on = dayTimes.includes(time);
            const disabled = !on && isPast(time);
            return (
              <li key={time}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={disabled}
                  onClick={() => (on ? onRemove(activeDay, time) : onAdd(activeDay, time))}
                  className={`h-10 w-full rounded-lg text-sm tabular-nums outline-offset-2 transition-colors ${
                    on
                      ? 'cursor-pointer bg-primary/15 font-medium text-white ring-1 ring-inset ring-primary'
                      : disabled
                        ? 'cursor-not-allowed bg-white/[0.02] text-zinc-700 ring-1 ring-inset ring-white/5'
                        : 'cursor-pointer bg-white/5 text-zinc-300 ring-1 ring-inset ring-white/10 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {formatTime(time)}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-3 flex gap-2">
          <input
            type="time"
            value={customTime}
            onChange={(e) => { setCustomTime(e.target.value); setError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }}
            aria-label="Custom time"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'showtime-error' : undefined}
            className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-white/5 px-3 text-sm tabular-nums text-zinc-100 outline-none transition-colors [color-scheme:dark] focus:border-primary/60"
          />
          <button type="button" onClick={addCustom} className="btn-ghost h-10 shrink-0 gap-1.5 px-3.5 text-sm">
            <Plus size={14} aria-hidden="true" />
            Add time
          </button>
        </div>
        {error && <p id="showtime-error" role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
      </div>

      <div className="mt-5 border-t border-white/10 pt-4">
        {scheduledDays.length === 0 ? (
          <p className="text-xs text-zinc-500">No showtimes yet. Pick a day, then tap the times you want.</p>
        ) : (
          <ul className="space-y-3">
            {scheduledDays.map((day) => (
              <li key={day}>
                <button
                  type="button"
                  onClick={() => selectDay(day)}
                  aria-current={day === activeDay ? 'date' : undefined}
                  className={`cursor-pointer text-xs font-medium transition-colors hover:text-white ${day === activeDay ? 'text-white' : 'text-zinc-400'}`}
                >
                  {formatDay(day)}
                </button>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {selection[day].map((time) => (
                    <li key={time} className="inline-flex items-center rounded-md bg-white/5 py-0.5 pl-2.5 pr-0.5 text-xs tabular-nums text-zinc-100 ring-1 ring-inset ring-white/10">
                      {formatTime(time)}
                      <button
                        type="button"
                        onClick={() => onRemove(day, time)}
                        aria-label={`Remove ${formatTime(time)} on ${formatDay(day)}`}
                        className="grid h-6 w-6 cursor-pointer place-items-center rounded text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-100"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default ShowtimePicker;
