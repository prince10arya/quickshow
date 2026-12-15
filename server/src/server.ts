import type { Server } from 'node:http';
import { app } from './app.js';
import { closeDb, connectDb } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeMcpClient } from './modules/chat/agent/mcp-client.js';

let httpServer: Server | null = null;

const shutdown = async (signal: string): Promise<void> => {
  logger.info(`[server] ${signal} received. Shutting down gracefully...`);
  httpServer?.close(() => logger.info('[server] HTTP server closed'));
  await closeMcpClient().catch(() => undefined);
  await closeDb().catch(() => undefined);
  process.exit(0);
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('uncaughtException', (error) => logger.error('[server] Uncaught exception', error));
process.on('unhandledRejection', (reason) => logger.error('[server] Unhandled rejection', reason));

await connectDb();
httpServer = app.listen(env.PORT, () => logger.info(`Server running on http://localhost:${env.PORT}`));
