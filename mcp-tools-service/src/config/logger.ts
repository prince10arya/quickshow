/**
 * All logging goes to stderr: in stdio transport mode stdout is reserved for the MCP protocol.
 */
const write = (level: string, args: readonly unknown[]): void => {
  if (level === 'INFO' && process.env.NODE_ENV === 'test') return;
  console.error(`[MCP Tools Service] ${level}`, ...args);
};

export const logger = {
  info: (...args: unknown[]): void => write('INFO', args),
  warn: (...args: unknown[]): void => write('WARN', args),
  error: (...args: unknown[]): void => write('ERROR', args),
};
