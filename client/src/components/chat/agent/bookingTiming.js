const TIME_ZONE = 'Asia/Kolkata';
const DAY_MS = 86_400_000;

// `en-CA` prints YYYY-MM-DD, which Date.parse reads as UTC midnight: one whole number per cinema-local calendar day.
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });
const dayNumber = (time) => Date.parse(dayFormat.format(time)) / DAY_MS;

/**
 * How far away a show is, in words, for the bookings widget. Counted in cinema-local calendar days, so a show at
 * 00:30 tomorrow is "Tomorrow" even when it is only two hours away.
 * @param {string | number | Date} startsAt
 * @param {number} [now]
 * @returns {{ label: string, state: 'soon' | 'upcoming' | 'past' } | null}
 */
export const describeShowTiming = (startsAt, now = Date.now()) => {
  const start = new Date(startsAt).getTime();
  if (Number.isNaN(start)) return null;
  if (start < now) return { label: 'Watched', state: 'past' };

  const minutes = Math.round((start - now) / 60_000);
  if (minutes < 60) return { label: `Starts in ${Math.max(minutes, 1)} min`, state: 'soon' };

  const days = dayNumber(start) - dayNumber(now);
  if (days === 0) return { label: `Today · in ${Math.floor(minutes / 60)}h`, state: 'soon' };
  if (days === 1) return { label: 'Tomorrow', state: 'upcoming' };
  return { label: `In ${days} days`, state: 'upcoming' };
};

const dateFormat = new Intl.DateTimeFormat('en-IN', { timeZone: TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' });
const timeFormat = new Intl.DateTimeFormat('en-IN', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true });

/** `Sat, 20 Dec` and `6:30 pm` in cinema time. */
export const formatShowMoment = (startsAt) => {
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return { date: '', time: '' };
  return { date: dateFormat.format(date), time: timeFormat.format(date) };
};
