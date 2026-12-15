import { env } from './env.js';

type LogMeta = unknown;

const format = (level: string, message: string) => `[${level}] ${message}`;

export const logger = {
  debug: (message: string, meta?: LogMeta) => {
    if (env.NODE_ENV === 'development') console.debug(format('debug', message), ...(meta === undefined ? [] : [meta]));
  },
  info: (message: string, meta?: LogMeta) => console.log(format('info', message), ...(meta === undefined ? [] : [meta])),
  warn: (message: string, meta?: LogMeta) => console.warn(format('warn', message), ...(meta === undefined ? [] : [meta])),
  error: (message: string, meta?: LogMeta) => console.error(format('error', message), ...(meta === undefined ? [] : [meta])),
};

export type Logger = typeof logger;
