import type { Server } from 'node:http';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { app, closeMcpSessions, createMcpServer } from './app.js';
import { closeDb, connectDb } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';

const isStdioMode = process.argv.includes('--stdio') || env.MCP_TRANSPORT === 'stdio';
let httpServer: Server | undefined;

const shutdown = async (signal: string): Promise<void> => {
  logger.info(`${signal} received. Shutting down gracefully...`);
  if (httpServer) httpServer.close(() => logger.info('HTTP server closed'));
  await closeMcpSessions();
  await closeDb().catch(() => undefined);
  process.exit(0);
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('uncaughtException', (error) => logger.error('Uncaught Exception:', error));
process.on('unhandledRejection', (reason) => logger.error('Unhandled Rejection:', reason));

const startStdio = async (): Promise<void> => {
  logger.info('Starting in STDIO transport mode...');
  await createMcpServer().connect(new StdioServerTransport());
};

const startHttp = (): Promise<void> =>
  new Promise((resolve) => {
    httpServer = app.listen(env.PORT, () => {
      logger.info(`HTTP/SSE server running on http://localhost:${env.PORT}`);
      logger.info(`SSE endpoint: http://localhost:${env.PORT}/sse`);
      logger.info(`Health endpoint: http://localhost:${env.PORT}/health`);
      resolve();
    });
  });

const main = async (): Promise<void> => {
  await connectDb();
  if (isStdioMode) await startStdio();
  else await startHttp();
};

// On Vercel the platform invokes the exported app; the pool connects lazily on the first query.
if (!env.VERCEL) {
  main().catch((error: unknown) => {
    logger.error('Failed to start:', error);
    process.exit(1);
  });
}

export default app;
