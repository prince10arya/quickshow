// Pure helpers that turn the admin API payloads into the numbers the dashboard shows.
// The API is read as-is (no server change), so every helper tolerates missing or malformed fields.

/** Seat grid in SeatLayout.jsx: rows A-J, 9 seats each. */
export const SEATS_PER_SHOW = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const toDate = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const pad = (n) => String(n).padStart(2, '0');

/** Local calendar day key, e.g. `2026-12-16`. */
export const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const addDays = (date, n) => {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
};

export const seatsOf = (booking) => {
  const seats = booking?.bookedSeats ?? booking?.bookedSeates;
  if (Array.isArray(seats)) return seats;
  if (seats && typeof seats === 'object') return Object.values(seats);
  return [];
};

export const isConfirmed = (booking) => booking?.status === 'CONFIRMED';

export const amountOf = (booking) => toNumber(booking?.amount);

/** Bookings the API returned, minus anything without a usable creation date. */
export const withDates = (bookings) =>
  (Array.isArray(bookings) ? bookings : [])
    .map((booking) => ({ booking, at: toDate(booking?.createdAt) }))
    .filter((entry) => entry.at);

/**
 * One row per local day for the last `days` days ending today (oldest first), counting CONFIRMED bookings only.
 * Days with no sales are present with zeros so the chart axis is continuous.
 */
export const buildDailySeries = (bookings, days, now = new Date()) => {
  const today = startOfDay(now);
  const rows = [];
  const index = new Map();
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i);
    const row = { key: dayKey(date), date, revenue: 0, bookings: 0, seats: 0 };
    index.set(row.key, row);
    rows.push(row);
  }
  for (const { booking, at } of withDates(bookings)) {
    if (!isConfirmed(booking)) continue;
    const row = index.get(dayKey(at));
    if (!row) continue;
    row.revenue += amountOf(booking);
    row.bookings += 1;
    row.seats += seatsOf(booking).length;
  }
  return rows;
};

const inWindow = (at, from, to) => at >= from && at < to;

/** Totals for the window of `days` days ending today, plus the same-length window right before it. */
export const periodTotals = (bookings, days, now = new Date()) => {
  const end = addDays(startOfDay(now), 1);
  const start = addDays(end, -days);
  const prevStart = addDays(start, -days);
  const empty = () => ({ revenue: 0, bookings: 0, seats: 0, all: 0 });
  const current = empty();
  const previous = empty();
  for (const { booking, at } of withDates(bookings)) {
    const bucket = inWindow(at, start, end) ? current : inWindow(at, prevStart, start) ? previous : null;
    if (!bucket) continue;
    bucket.all += 1;
    if (!isConfirmed(booking)) continue;
    bucket.revenue += amountOf(booking);
    bucket.bookings += 1;
    bucket.seats += seatsOf(booking).length;
  }
  return { current, previous };
};

/** Percent change from `previous` to `current`. `null` when there is no baseline to compare with. */
export const percentChange = (current, previous) => {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
};

/** Bookings created inside the last `days` days (all statuses), newest first. */
export const bookingsInWindow = (bookings, days, now = new Date()) => {
  const end = addDays(startOfDay(now), 1);
  const start = addDays(end, -days);
  return withDates(bookings)
    .filter(({ at }) => inWindow(at, start, end))
    .sort((a, b) => b.at - a.at)
    .map(({ booking }) => booking);
};

/** Top movies by confirmed revenue or confirmed bookings. `by` is 'revenue' or 'bookings'. */
export const topMovies = (bookings, { by = 'revenue', limit = 5 } = {}) => {
  const byMovie = new Map();
  for (const booking of bookings) {
    if (!isConfirmed(booking)) continue;
    const movie = booking?.show?.movie;
    const id = movie?._id ?? booking?.show?._id ?? 'unknown';
    const entry = byMovie.get(id) ?? {
      id,
      title: movie?.title || 'Unknown movie',
      poster: movie?.poster_path || null,
      revenue: 0,
      bookings: 0,
      seats: 0,
    };
    entry.revenue += amountOf(booking);
    entry.bookings += 1;
    entry.seats += seatsOf(booking).length;
    byMovie.set(id, entry);
  }
  const other = by === 'revenue' ? 'bookings' : 'revenue';
  return [...byMovie.values()]
    .sort((a, b) => b[by] - a[by] || b[other] - a[other] || a.title.localeCompare(b.title))
    .slice(0, limit);
};

export const STATUS_ORDER = ['CONFIRMED', 'PENDING', 'PAYMENT_PENDING', 'FAILED', 'CANCELLED', 'REFUND_PENDING', 'REFUNDED'];

export const STATUS_LABELS = {
  CONFIRMED: 'Confirmed',
  PENDING: 'Pending',
  PAYMENT_PENDING: 'Awaiting payment',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  REFUND_PENDING: 'Refund pending',
  REFUNDED: 'Refunded',
};

export const statusLabel = (status) => STATUS_LABELS[status] ?? (status ? String(status) : 'Unknown');

/** Count per status, ordered, only statuses that occur. */
export const statusBreakdown = (bookings) => {
  const counts = new Map();
  for (const booking of bookings) {
    const status = booking?.status || 'UNKNOWN';
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  const known = STATUS_ORDER.filter((s) => counts.has(s));
  const unknown = [...counts.keys()].filter((s) => !STATUS_ORDER.includes(s));
  return [...known, ...unknown].map((status) => ({ status, label: statusLabel(status), count: counts.get(status) }));
};

/** Seats sold vs capacity for one show from `GET /api/admin/all-shows`. */
export const occupancyOf = (show, capacity = SEATS_PER_SHOW) => {
  const sold = show?.occupiedSeats && typeof show.occupiedSeats === 'object' ? Object.keys(show.occupiedSeats).length : 0;
  const pct = capacity > 0 ? Math.min(100, (sold / capacity) * 100) : 0;
  return { sold, capacity, pct };
};

/** Seat-weighted average fill across shows. `null` when there are no shows. */
export const averageOccupancy = (shows, capacity = SEATS_PER_SHOW) => {
  if (!Array.isArray(shows) || shows.length === 0) return null;
  const sold = shows.reduce((sum, show) => sum + occupancyOf(show, capacity).sold, 0);
  return Math.min(100, (sold / (shows.length * capacity)) * 100);
};

/** Compact showtime label, e.g. "Wed, Dec 16, 4:08 PM". */
export const shortDateTime = (value) => {
  const at = toDate(value);
  return at
    ? at.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'Time unavailable';
};

/** Short relative label: "just now", "5m ago", "3h ago", "2d ago", then a date. */
export const timeAgo = (value, now = new Date()) => {
  const at = toDate(value);
  if (!at) return '';
  const diff = now.getTime() - at.getTime();
  if (diff < 0) return 'just now';
  if (diff < 60 * 1000) return 'just now';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / (60 * 1000))}m ago`;
  if (diff < DAY_MS) return `${Math.floor(diff / (60 * 60 * 1000))}h ago`;
  if (diff < 7 * DAY_MS) return `${Math.floor(diff / DAY_MS)}d ago`;
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** "Today", "Tomorrow", "Starts in 3h", or null for later dates. Used on upcoming shows. */
export const startsSoonLabel = (value, now = new Date()) => {
  const at = toDate(value);
  if (!at) return null;
  const diff = at.getTime() - now.getTime();
  if (diff < 0) return 'Started';
  if (diff < 60 * 60 * 1000) return `In ${Math.max(1, Math.round(diff / (60 * 1000)))}m`;
  if (diff < 6 * 60 * 60 * 1000) return `In ${Math.round(diff / (60 * 60 * 1000))}h`;
  const today = startOfDay(now);
  const day = startOfDay(at);
  const dayDiff = Math.round((day - today) / DAY_MS);
  if (dayDiff === 0) return 'Today';
  if (dayDiff === 1) return 'Tomorrow';
  return null;
};

const MONEY = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const COMPACT = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export const formatMoney = (value, currency = '') => `${currency}${MONEY.format(Math.round(toNumber(value)))}`;
export const formatCompact = (value) => COMPACT.format(toNumber(value));
export const formatNumber = (value) => MONEY.format(toNumber(value));
export const formatPercent = (value, digits = 0) => `${toNumber(value).toFixed(digits)}%`;

/** Up to two capital letters for an avatar. */
export const initials = (name) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?';

/** Slices `items` into pages. */
export const paginate = (items, page, pageSize) => {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const safe = Math.min(Math.max(1, page), pageCount);
  return { page: safe, pageCount, rows: items.slice((safe - 1) * pageSize, safe * pageSize) };
};
