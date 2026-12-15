import { CHAT_CONFIG } from '../chat.config.js';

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

type DateInput = string | number | Date;

/** `YYYY-MM-DD` in the chat time zone (IST by default). */
export const formatShowDate = (date: DateInput): string => dateFormatter.format(new Date(date));

/** `HH:mm` (24h) in the chat time zone. */
export const formatShowTime = (date: DateInput): string => timeFormatter.format(new Date(date));

export const getTodayDateString = (): string => formatShowDate(new Date());

/** 'Today' / 'Tomorrow' for those dates, otherwise the date string itself. */
export const getRelativeDateLabel = (dateStr: string): string => {
  const today = getTodayDateString();
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = formatShowDate(tomorrowDate);

  if (dateStr === today) return 'Today';
  if (dateStr === tomorrow) return 'Tomorrow';
  return dateStr;
};
