import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { logger } from '../config/logger.js';
import { bookingSummaryTool } from './bookingSummary.tool.js';
import { listByGenreTool } from './listByGenre.tool.js';
import { listMoviesTool } from './listMovies.tool.js';
import { movieDetailsTool } from './movieDetails.tool.js';
import { myBookingsTool } from './myBookings.tool.js';
import { searchShowsTool } from './searchShows.tool.js';
import { showAvailabilityTool } from './showAvailability.tool.js';
import { suggestSeatsTool } from './suggestSeats.tool.js';
import type { ToolDefinition } from './tool-types.js';

export const ALL_TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  listMoviesTool,
  listByGenreTool,
  movieDetailsTool,
  searchShowsTool,
  showAvailabilityTool,
  suggestSeatsTool,
  bookingSummaryTool,
  myBookingsTool,
];

export const registerAllTools = (server: McpServer): void => {
  for (const tool of ALL_TOOL_DEFINITIONS) tool.register(server);
  logger.info(`Registered ${ALL_TOOL_DEFINITIONS.length} tools`);
};
