import cors from 'cors';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { logger } from './config/logger.js';
import { ALL_TOOL_DEFINITIONS, registerAllTools } from './tools/index.js';

interface McpSession {
  transport: SSEServerTransport;
  server: McpServer;
}

const sessions = new Map<string, McpSession>();

export const createMcpServer = (): McpServer => {
  const server = new McpServer({ name: 'quickshow-mcp-tools', version: '1.0.0' });
  registerAllTools(server);
  return server;
};

/** Closes every open SSE session (used on shutdown). */
export const closeMcpSessions = async (): Promise<void> => {
  for (const { server } of sessions.values()) await server.close().catch(() => undefined);
  sessions.clear();
};

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const createApp = (): Express => {
  const app = express();
  app.use(cors({ origin: '*' }));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'quickshow-mcp-tools',
      transport: 'sse',
      toolCount: ALL_TOOL_DEFINITIONS.length,
      tools: ALL_TOOL_DEFINITIONS.map((tool) => tool.name),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/sse', async (_req, res) => {
    try {
      const server = createMcpServer();
      const transport = new SSEServerTransport('/messages', res);
      sessions.set(transport.sessionId, { transport, server });
      logger.info(`SSE client connected (session ${transport.sessionId})`);

      res.on('close', () => {
        logger.info(`SSE connection closed (session ${transport.sessionId})`);
        sessions.delete(transport.sessionId);
        void server.close().catch(() => undefined);
      });

      await server.connect(transport);
    } catch (error) {
      logger.error('SSE connection error:', errorMessage(error));
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: 'Failed to establish SSE transport', message: errorMessage(error) });
      }
    }
  });

  app.post('/messages', async (req, res) => {
    try {
      const sessionId = req.query.sessionId;
      if (typeof sessionId !== 'string' || !sessionId) {
        logger.warn('Missing sessionId in POST /messages');
        res.status(400).json({ success: false, error: 'Missing sessionId query parameter' });
        return;
      }

      const session = sessions.get(sessionId);
      if (!session) {
        logger.warn(`Session not found: ${sessionId}`);
        res.status(404).json({ success: false, error: `Session not found: ${sessionId}` });
        return;
      }

      await session.transport.handlePostMessage(req, res, req.body);
    } catch (error) {
      logger.error('Error handling message:', errorMessage(error));
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: 'Failed to process message', message: errorMessage(error) });
      }
    }
  });

  app.use((req, res) => {
    res.status(404).json({ success: false, error: `Cannot ${req.method} ${req.originalUrl}` });
  });

  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    logger.error('Unhandled route error:', error);
    const status =
      typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;
    res.status(status).json({ success: false, error: errorMessage(error) || 'Internal MCP Service Error' });
  };
  app.use(errorHandler);

  return app;
};

export const app = createApp();
export default app;
