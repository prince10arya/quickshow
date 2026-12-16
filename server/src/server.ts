import type { Server } from 'node:http';
import { app } from './app.js';
import { closeDb, connectDb } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeMcpClient } from './modules/chat/agent/mcp-client.js';
import { registerPreferenceLearning, whenLearningIdle } from './modules/memory/preference-learning.hooks.js';

let httpServer: Server | null = null;
let shuttingDown = false;

/** Hard stop if connections or the database do not close in time. */
const FORCE_EXIT_AFTER_MS = 10_000;

const shutdown = async (reason: string, exitCode: number): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`[server] ${reason}. Shutting down gracefully...`);
  setTimeout(() => process.exit(exitCode), FORCE_EXIT_AFTER_MS).unref();
  await new Promise<void>((resolve) => (httpServer ? httpServer.close(() => resolve()) : resolve()));
  await whenLearningIdle();
  await closeMcpClient().catch(() => undefined);
  await closeDb().catch(() => undefined);
  process.exit(exitCode);
};

process.on('SIGTERM', () => void shutdown('SIGTERM received', 0));
process.on('SIGINT', () => void shutdown('SIGINT received', 0));
// After an uncaught exception the process state is unknown: stop and let the process manager restart it.
process.on('uncaughtException', (error) => {
  logger.error('[server] Uncaught exception', error);
  void shutdown('Uncaught exception', 1);
});
// A rejected promise nobody awaited is a bug, but not proof of corrupted state: log it and keep serving.
process.on('unhandledRejection', (reason) => logger.error('[server] Unhandled rejection', reason));

try {
  await connectDb();
} catch (error) {
  logger.error('[server] Could not connect to the database. Check DATABASE_URL and that the database is reachable.', error);
  process.exit(1);
}
registerPreferenceLearning();
httpServer = app.listen(env.PORT, () => logger.info(`Server running on http://localhost:${env.PORT}`));
