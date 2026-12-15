const DAY_MS = 24 * 60 * 60 * 1000;

/** A session lives 7 days from its last use (sliding)... */
export const SESSION_TTL_MS = 7 * DAY_MS;
/** ...but never longer than 30 days from login, so a stolen cookie cannot be kept alive forever. */
export const SESSION_MAX_AGE_MS = 30 * DAY_MS;
/** Expiry is only rewritten when the last write is older than this, to avoid a DB write per request. */
export const SESSION_TOUCH_INTERVAL_MS = 60 * 60 * 1000;
