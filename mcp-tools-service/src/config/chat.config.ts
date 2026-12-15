import { env } from './env.js';

export const CHAT_CONFIG = {
  MAX_TICKETS: 5,
  TIME_ZONE: env.CHAT_TIME_ZONE,
  MAX_UPCOMING_DAYS: 7,
} as const;
