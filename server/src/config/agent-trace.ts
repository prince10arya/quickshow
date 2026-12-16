import { env } from './env.js';
import { logger } from './logger.js';

const MAX_STRING = 300;
const MAX_LINE = 2000;

const clipLongStrings = (_key: string, value: unknown) =>
  typeof value === 'string' && value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…(+${value.length - MAX_STRING} chars)` : value;

/**
 * Development-only debug trace for the agent: one greppable line per event with the real values
 * (`[Trace:Memory] signals_parsed {...}`). Does nothing, and builds nothing, outside NODE_ENV=development.
 * Long strings are clipped; pass `maxChars` for a payload worth reading whole, such as the system prompt.
 * Never throws, so a trace can never break a chat turn.
 */
export const trace = (scope: string, event: string, data?: unknown, maxChars = MAX_LINE): void => {
  if (env.NODE_ENV !== 'development') return;
  try {
    const json = data === undefined ? '' : JSON.stringify(data, maxChars > MAX_LINE ? undefined : clipLongStrings);
    const body = json.length > maxChars ? `${json.slice(0, maxChars)}…(+${json.length - maxChars} chars)` : json;
    logger.debug(`[Trace:${scope}] ${event}${body ? ` ${body}` : ''}`);
  } catch {
    // unserialisable data (circular, BigInt): skip the line
  }
};
