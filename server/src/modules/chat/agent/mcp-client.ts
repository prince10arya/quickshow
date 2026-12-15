import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { MultiServerMCPClient } from '@langchain/mcp-adapters';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { ApiError } from '../../../utils/api-error.js';

const SERVER_NAME = 'quickshow-mcp';
const SSE_TIMEOUT_MS = 3500;
const STDIO_TIMEOUT_MS = 5000;

const currentDir = path.dirname(fileURLToPath(import.meta.url));
/** `mcp-tools-service` sits next to `server/` in the repo (src/modules/chat/agent -> repo root is 5 levels up). */
const mcpServiceDir = path.resolve(currentDir, '../../../../../mcp-tools-service');
const stdioServiceScript = path.join(mcpServiceDir, 'src', 'server.ts');

let cachedClient: MultiServerMCPClient | null = null;
let cachedTools: StructuredToolInterface[] | null = null;
let pendingTools: Promise<StructuredToolInterface[]> | null = null;

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const withTimeout = <T>(promise: Promise<T>, ms: number, message: string): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const toolNames = (tools: readonly StructuredToolInterface[]): string => tools.map((tool) => tool.name).join(', ');

const connect = async (): Promise<StructuredToolInterface[]> => {
  const sseUrl = env.MCP_SERVER_URL || 'http://localhost:3002/sse';

  // 1. HTTP/SSE transport first (the deployed mcp-tools-service)
  try {
    logger.info(`[Server:MCPClient] Connecting to MCP service via SSE (${sseUrl})...`);
    const sseClient = new MultiServerMCPClient({
      prefixToolNameWithServerName: false,
      mcpServers: { [SERVER_NAME]: { transport: 'sse', url: sseUrl } },
      onConnectionError: 'throw',
    });
    const tools = await withTimeout(sseClient.getTools(), SSE_TIMEOUT_MS, `SSE connection timed out after ${SSE_TIMEOUT_MS}ms`);
    if (tools.length > 0) {
      cachedClient = sseClient;
      cachedTools = tools;
      logger.info(`[Server:MCPClient] Connected via SSE (${tools.length} tools registered: ${toolNames(tools)})`);
      return tools;
    }
  } catch (sseError) {
    logger.warn(
      `[Server:MCPClient] SSE connection to ${sseUrl} failed: ${errorMessage(sseError)}. Falling back to STDIO transport...`
    );
  }

  // 2. Fall back to a local STDIO child process
  try {
    logger.info(`[Server:MCPClient] Connecting to MCP service via STDIO (${stdioServiceScript})...`);
    const stdioClient = new MultiServerMCPClient({
      prefixToolNameWithServerName: false,
      mcpServers: {
        [SERVER_NAME]: {
          transport: 'stdio',
          command: process.execPath,
          args: ['--import', 'tsx', stdioServiceScript, '--stdio'],
          cwd: mcpServiceDir,
        },
      },
    });
    const tools = await withTimeout(stdioClient.getTools(), STDIO_TIMEOUT_MS, `STDIO transport timed out after ${STDIO_TIMEOUT_MS}ms`);
    cachedClient = stdioClient;
    cachedTools = tools;
    logger.info(`[Server:MCPClient] Connected via STDIO (${tools.length} tools registered: ${toolNames(tools)})`);
    return tools;
  } catch (stdioError) {
    cachedClient = null;
    cachedTools = null;
    logger.error(`[Server:MCPClient] Both SSE and STDIO transports failed: ${errorMessage(stdioError)}`);
    throw ApiError.serviceUnavailable(`MCP tools service is unavailable: ${errorMessage(stdioError)}`);
  }
};

/**
 * The chat tools, discovered from `mcp-tools-service` over MCP (cached after the first successful connection).
 * The server never implements or runs DB-backed tools itself.
 */
export const getMcpChatTools = async (): Promise<StructuredToolInterface[]> => {
  if (cachedTools?.length) return cachedTools;
  pendingTools ??= connect().finally(() => {
    pendingTools = null;
  });
  return pendingTools;
};

/** Forgets the cached client/tools (the next call reconnects). Does not close anything. */
export const resetMcpClientCache = (): void => {
  cachedClient = null;
  cachedTools = null;
  pendingTools = null;
};

export const closeMcpClient = async (): Promise<void> => {
  const client = cachedClient;
  cachedClient = null;
  cachedTools = null;
  pendingTools = null;
  if (client) await client.close().catch(() => undefined);
};
