import { CHAT_CONFIG } from '../config/chat.config.js';

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CHAT_CONFIG.TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: CHAT_CONFIG.TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

type DateInput = Date | string | number;

/** `YYYY-MM-DD` in the configured chat time zone. */
export const formatShowDate = (date: DateInput): string => dateFormatter.format(new Date(date));
/** `HH:mm` (24h) in the configured chat time zone. */
export const formatShowTime = (date: DateInput): string => timeFormatter.format(new Date(date));

export const getTodayDateString = (now: Date = new Date()): string => formatShowDate(now);

export const getRelativeDateLabel = (dateStr: string, now: Date = new Date()): string => {
  const today = getTodayDateString(now);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = formatShowDate(tomorrowDate);

  if (dateStr === today) return 'Today';
  if (dateStr === tomorrow) return 'Tomorrow';
  return dateStr;
};
