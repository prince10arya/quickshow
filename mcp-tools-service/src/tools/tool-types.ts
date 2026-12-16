import type { McpServer, ToolCallback } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { z } from 'zod';
import { logger } from '../config/logger.js';

export type ToolPayload = Record<string, unknown>;

/** MCP content block result. `structuredContent` mirrors the JSON text for clients that read it. */
export interface ToolResult {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  structuredContent: ToolPayload;
}

export const toolResult = (payload: ToolPayload): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(payload) }],
  structuredContent: payload,
});

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface ToolSpec<Shape extends z.ZodRawShape> {
  name: string;
  title: string;
  description: string;
  inputSchema: Shape;
  handler: (args: z.objectOutputType<Shape, z.ZodTypeAny>) => Promise<ToolResult>;
}

/** Type-erased tool: keeps the schema/handler generics private to `defineTool`. */
export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  register: (server: McpServer) => void;
}

const summarize = (payload: ToolPayload): string => {
  const { movies, shows, bookings, bookingSummary, seats, show, movie, message } = payload;
  if (Array.isArray(bookings)) return `found ${bookings.length} bookings`;
  if (Array.isArray(movies)) return `found ${movies.length} movies`;
  if (Array.isArray(shows)) return `found ${shows.length} shows`;
  if (bookingSummary) return 'booking summary prepared';
  if (Array.isArray(seats)) return `seats: ${seats.join(', ')}`;
  if (show) return 'availability checked';
  if (movie) return 'movie details';
  return typeof message === 'string' ? message : 'ok';
};

export const defineTool = <Shape extends z.ZodRawShape>(spec: ToolSpec<Shape>): ToolDefinition => ({
  name: spec.name,
  title: spec.title,
  description: spec.description,
  register: (server) => {
    server.registerTool(
      spec.name,
      { title: spec.title, description: spec.description, inputSchema: spec.inputSchema },
      (async (args: z.objectOutputType<Shape, z.ZodTypeAny>) => {
        const startTime = Date.now();
        logger.info(`tool "${spec.name}" invoked`, JSON.stringify(args ?? {}));
        try {
          const result = await spec.handler(args);
          logger.info(`tool "${spec.name}" finished in ${Date.now() - startTime}ms [${summarize(result.structuredContent)}]`);
          return result;
        } catch (error) {
          logger.error(`tool "${spec.name}" failed after ${Date.now() - startTime}ms:`, errorMessage(error));
          throw error;
        }
        // The SDK's conditional callback type cannot be resolved for a generic Shape.
      }) as unknown as ToolCallback<Shape>
    );
  },
});
