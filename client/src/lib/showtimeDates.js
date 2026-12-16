// Local-time date helpers for the admin showtime picker. Day keys are plain 'YYYY-MM-DD' strings,
// time keys are 'HH:mm'. Both sort correctly as text and never go through UTC, so no off-by-one days.

const pad = (n) => String(n).padStart(2, '0');

export const toDayKey = (year, monthIndex, day) => `${year}-${pad(monthIndex + 1)}-${pad(day)}`;

export const dayKeyOf = (date) => toDayKey(date.getFullYear(), date.getMonth(), date.getDate());

export const todayKey = () => dayKeyOf(new Date());

export const nowTimeKey = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const parseDayKey = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return { year: y, monthIndex: m - 1, day: d };
};

export const addDays = (key, delta) => {
  const { year, monthIndex, day } = parseDayKey(key);
  return dayKeyOf(new Date(year, monthIndex, day + delta));
};

export const addMonths = (key, delta) => {
  const { year, monthIndex } = parseDayKey(key);
  return dayKeyOf(new Date(year, monthIndex + delta, 1));
};

export const formatDay = (key, options = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) =>
  new Date(`${key}T00:00:00`).toLocaleDateString('en-US', options);

export const formatMonth = (key) => formatDay(key, { month: 'long', year: 'numeric' });

export const formatTime = (time) => {
  const [h, m] = time.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};
