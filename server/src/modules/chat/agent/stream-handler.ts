import { randomUUID } from 'node:crypto';
import { logger } from '../../../config/logger.js';
import { trace } from '../../../config/agent-trace.js';
import { bookingSessionService } from '../../booking-sessions/booking-session.service.js';
import type { BookingSession } from '../../booking-sessions/booking-session.types.js';
import { contextSerializer, resolveContextPreferences } from '../../context/context.serializer.js';
import { toToolPreferenceArgs } from '../../memory/preference-tool-args.js';
import { ALL_SEAT_IDS } from '../../inventory/inventory.types.js';
import type { RecommendationEventRepositoryPort } from '../../memory/preference-learning.types.js';
import { preferenceLearningService } from '../../memory/preference-learning.service.js';
import { recommendationExposureService } from '../../memory/recommendation-exposure.service.js';
import { agentEventRepository } from '../agent-event.repository.js';
import type { UsageMessage } from '../budget/budget.service.js';
import type {
  AgentEmittedEvent,
  AgentRunInput,
  AgentRunResult,
  AgentRunner,
  GenerativeWidget,
} from '../chat.types.js';
import { AGENT_EVENT_STATUS, AGENT_EVENT_TYPE, type BookingSummaryPayload } from '../conversation.types.js';
import { buildSystemPrompt } from '../prompts/system-prompt.js';
import { createBookingConciergeAgent, type StreamingAgent } from './agent.factory.js';
import { getMcpChatTools } from './mcp-client.js';
import { withSystemInputs } from './tool-defaults.js';
import { extractJsonPayload, isRecord, parseAgentEvent } from './stream-events.js';

const RECURSION_LIMIT = 8;

const SEAT_RECOMMENDATION_TOOL = 'suggest_contiguous_seats';
const GENRE_SEARCH_TOOL = 'list_movies_by_genre';
/** Recorded on every recommendation so personalised and plain offers can be compared later. */
const PERSONALISED_POLICY = 'v2-preference-ranked';
const isSeatGroup = (value: unknown): value is string[] => Array.isArray(value) && value.every((seat) => typeof seat === 'string');
const ALL_SEATS: readonly string[] = ALL_SEAT_IDS.flat();

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const parseIfJson = (input: unknown): unknown => {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input) as unknown;
  } catch {
    return input; // keep as string
  }
};

const arrayOrEmpty = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const asPositiveNumber = (value: unknown): number | null => (typeof value === 'number' && value > 0 ? value : null);

/**
 * Maps a tool result to the generative UI widget the client renders, or null when the output has none.
 * Precedence: movies -> shows -> bookings -> bookingSummary -> seats (the `movies`, `shows`, `bookings`, `bookingSummary` keys are the client contract).
 */
export const widgetFromToolOutput = (output: unknown): GenerativeWidget | null => {
  if (!isRecord(output)) return null;

  if (Array.isArray(output.movies) && output.movies.length > 0) {
    return { type: 'movie_grid', genre: typeof output.genre === 'string' && output.genre ? output.genre : null, movies: output.movies };
  }
  if (Array.isArray(output.shows) && output.shows.length > 0) {
    return { type: 'showtimes', shows: output.shows };
  }
  if (Array.isArray(output.bookings) && output.bookings.length > 0) {
    return { type: 'my_bookings', bookings: output.bookings };
  }
  if (output.bookingSummary && isRecord(output.bookingSummary)) {
    return { type: 'booking_summary', bookingSummary: output.bookingSummary };
  }
  if ((Array.isArray(output.seats) || Array.isArray(output.occupiedSeats)) && output.showId) {
    const seats = arrayOrEmpty(output.seats);
    return {
      type: 'seat_picker',
      showId: String(output.showId),
      movieTitle: typeof output.movieTitle === 'string' && output.movieTitle ? output.movieTitle : 'Movie Show',
      selectedSeats: seats,
      ticketCount: asPositiveNumber(output.ticketCount) ?? (seats.length || 1),
      pricePerTicket: typeof output.pricePerTicket === 'number' ? output.pricePerTicket : 0,
      totalAmount: typeof output.totalAmount === 'number' ? output.totalAmount : 0,
      occupiedSeats: arrayOrEmpty(output.occupiedSeats),
      date: typeof output.date === 'string' && output.date ? output.date : null,
      time: typeof output.time === 'string' && output.time ? output.time : null,
    };
  }
  return null;
};

/** What the stream handler writes to / calls on the outside world. Defaults are the real implementations. */
export interface StreamHandlerDeps {
  bookingSessions: Pick<typeof bookingSessionService, 'handleToolResult'>;
  agentEvents: Pick<typeof agentEventRepository, 'createEvent'>;
  /** Optional: when absent, recommendation exposure is not logged. */
  recommendations?: RecommendationEventRepositoryPort;
  /** Optional: when absent, genre searches are not recorded as weak evidence. */
  searches?: { recordGenreSearch(userId: string, conversationId: string, genre: string): Promise<unknown> };
  now: () => number;
}

const defaultDeps: StreamHandlerDeps = {
  bookingSessions: bookingSessionService,
  agentEvents: agentEventRepository,
  recommendations: recommendationExposureService,
  searches: preferenceLearningService,
  now: () => Date.now(),
};

export interface RunAgentStreamParams extends AgentRunInput {
  agent: StreamingAgent;
}

/**
 * Drives one agent run: consumes the LangChain event stream, forwards tokens / tool activity / widgets through
 * `onEvent`, persists agent events, keeps the booking session in step with tool results, and returns the final answer.
 */
export const runAgentStream = async (
  { agent, message, history, onEvent, conversationId, userId, context, onUsage }: RunAgentStreamParams,
  deps: StreamHandlerDeps = defaultDeps
): Promise<AgentRunResult> => {
  const providerLabel = agent.provider?.toUpperCase() ?? 'UNKNOWN';
  const inputMessages = [
    ...history.map((item) => ({ role: item.role === 'assistant' ? ('assistant' as const) : ('user' as const), content: item.content })),
    { role: 'user' as const, content: message },
  ];

  logger.info(
    `[Server:Agent] Starting execution with [${providerLabel}] model: "${agent.modelName}" | msg: "${message.slice(0, 50)}${message.length > 50 ? '...' : ''}" | history: ${history.length} msgs`
  );

  trace('Agent', 'run_started', { provider: providerLabel, model: agent.modelName, conversationId, message, history: history.length });

  let accumulatedText = '';
  let activeBookingSummary: BookingSummaryPayload | null = null;
  let bookingState: BookingSession | null = context?.bookingState ?? null;
  const generativeWidgets: GenerativeWidget[] = [];
  const usageMessages: UsageMessage[] = [];
  const toolStartTimes = new Map<string, number>();

  const persistEvent = (input: Parameters<StreamHandlerDeps['agentEvents']['createEvent']>[0]): void => {
    deps.agentEvents
      .createEvent(input)
      .catch((error: unknown) => logger.warn(`[StreamHandler] AgentEvent save failed: ${errorMessage(error)}`));
  };

  /**
   * Records which seats were offered, out of which were free, so later choices can be compared with what was shown.
   * Fire and forget: it never delays or fails the turn. Returns the id to put on the widget, or undefined when nothing is logged.
   */
  const logSeatRecommendation = (widget: GenerativeWidget, output: unknown): string | undefined => {
    if (!userId || !deps.recommendations || widget.type !== 'seat_picker' || widget.selectedSeats.length === 0) return undefined;
    const seats = widget.selectedSeats.filter((seat): seat is string => typeof seat === 'string');
    if (seats.length === 0) return undefined;
    const taken = new Set(widget.occupiedSeats.filter((seat): seat is string => typeof seat === 'string'));
    const recommendationId = randomUUID();
    // A preference-ranked answer carries the next best groups; they were on offer too, in this order.
    const ranked = isRecord(output) && Array.isArray(output.alternatives) ? output.alternatives.filter(isSeatGroup) : null;
    deps.recommendations
      .record({
        id: recommendationId,
        userId,
        sessionId: bookingState?.id ?? null,
        kind: 'seat',
        availableAlternatives: ALL_SEATS.filter((seat) => !taken.has(seat)),
        recommendedOptions: [seats],
        displayedAlternatives: [seats, ...(ranked ?? [])],
        policyVersion: ranked ? PERSONALISED_POLICY : 'v1',
        context: { showId: widget.showId, ticketCount: widget.ticketCount, tool: SEAT_RECOMMENDATION_TOOL, personalised: ranked !== null },
      })
      .catch((error: unknown) => logger.warn(`[StreamHandler] Recommendation log failed: ${errorMessage(error)}`));
    return recommendationId;
  };

  try {
    const eventStream = await agent.streamEvents(
      { messages: inputMessages },
      { version: 'v2', recursionLimit: RECURSION_LIMIT }
    );

    for await (const raw of eventStream) {
      const event = parseAgentEvent(raw);
      if (!event) continue;

      switch (event.kind) {
        case 'model_start':
          logger.info(`[Server:Agent] Invoking chat model: [${providerLabel}] "${agent.modelName}"`);
          break;

        case 'model_stream':
          if (event.text) {
            accumulatedText += event.text;
            onEvent({ type: 'token', token: event.text });
          }
          break;

        case 'tool_start': {
          const startedAt = deps.now();
          toolStartTimes.set(event.runId ?? event.name, startedAt);
          const input = parseIfJson(event.input);
          logger.info(`[Server:Agent] on_tool_start: "${event.name}"`, input);
          trace('Tool', 'call', { tool: event.name, input });

          if (conversationId) {
            persistEvent({
              conversationId,
              type: AGENT_EVENT_TYPE.TOOL_START,
              toolName: event.name,
              status: AGENT_EVENT_STATUS.RUNNING,
              metadata: { input },
              startedAt: new Date(startedAt),
            });
          }

          onEvent({ type: 'tool_start', tool: event.name, toolName: event.name, input, timestamp: startedAt });
          break;
        }

        case 'tool_end': {
          const completedAt = deps.now();
          const key = event.runId ?? event.name;
          const durationMs = Math.max(0, completedAt - (toolStartTimes.get(key) ?? completedAt));
          toolStartTimes.delete(key);

          const output = extractJsonPayload(event.output);

          // Deterministic booking state update: application code (not the LLM) drives the session.
          if (bookingState) {
            try {
              bookingState = await deps.bookingSessions.handleToolResult(bookingState, event.name, output);
            } catch (error) {
              logger.warn(`[StreamHandler] Booking state update from tool failed: ${errorMessage(error)}`);
            }
          }

          trace('Booking', 'state_after_tool', bookingState && { tool: event.name, status: bookingState.status, version: bookingState.version, slots: bookingState.slots });
          let widget = widgetFromToolOutput(output);
          if (userId && conversationId && event.name === GENRE_SEARCH_TOOL && widget?.type === 'movie_grid' && widget.genre) {
            deps.searches
              ?.recordGenreSearch(userId, conversationId, widget.genre)
              .catch((error: unknown) => logger.warn(`[StreamHandler] Search log failed: ${errorMessage(error)}`));
          }
          if (widget && event.name === SEAT_RECOMMENDATION_TOOL) {
            const recommendationId = logSeatRecommendation(widget, output);
            if (recommendationId && widget.type === 'seat_picker') widget = { ...widget, recommendationId };
          }
          if (widget) {
            generativeWidgets.push(widget);
            if (widget.type === 'booking_summary') activeBookingSummary = widget.bookingSummary;
          }

          logger.info(`[Server:Agent] on_tool_end: "${event.name}" (${durationMs}ms) | widget: ${widget ? widget.type : 'none'}`);
          trace('Tool', 'result', { tool: event.name, durationMs, widget: widget?.type ?? null, output });

          if (conversationId) {
            persistEvent({
              conversationId,
              type: AGENT_EVENT_TYPE.TOOL_SUCCESS,
              toolName: event.name,
              status: AGENT_EVENT_STATUS.SUCCESS,
              metadata: { output },
              completedAt: new Date(completedAt),
              durationMs,
            });
          }

          const toolEnd: AgentEmittedEvent = {
            type: 'tool_end',
            tool: event.name,
            toolName: event.name,
            output,
            durationMs,
            widget,
          };
          onEvent(toolEnd);
          if (widget) onEvent({ type: 'ui', widget });
          break;
        }

        case 'chain_end':
          usageMessages.push(...event.messages);
          break;
      }
    }

    trace('Agent', 'final_answer', { text: accumulatedText.trim(), widgets: generativeWidgets.map((w) => w.type), bookingStatus: bookingState?.status ?? null });
    logger.info(
      `[Server:Agent] Execution completed | chars: ${accumulatedText.length} | widgets: ${generativeWidgets.length} | summary: ${activeBookingSummary ? 'yes' : 'no'}`
    );

    return {
      message: accumulatedText.trim(),
      bookingSummary: activeBookingSummary,
      generativeWidgets,
      bookingState,
    };
  } catch (error) {
    logger.error(`[Server:Agent] Agent stream error: ${errorMessage(error)}`);
    trace('Agent', 'run_failed', { error: error instanceof Error ? (error.stack ?? error.message) : String(error) }, 4000);
    throw error;
  } finally {
    onUsage?.(usageMessages);
  }
};

/**
 * The production agent runner: serialises the context into the system prompt, builds the MCP-backed agent and streams it.
 * Budget reservation/settlement belongs to the caller (see `ChatService`).
 */
export const streamAgentExecution: AgentRunner = async (input) => {
  const systemPrompt = input.context
    ? buildSystemPrompt(contextSerializer.serialize(input.context, input.message))
    : undefined;
  const resolution = input.context ? resolveContextPreferences(input.context, input.message) : null;
  const preferences = resolution ? toToolPreferenceArgs(resolution.resolved) : {};
  if (resolution) {
    trace('Agent', 'resolved_preferences', {
      resolved: resolution.resolved.map(({ key, value, polarity, tier }) => ({ key, value, polarity, tier })),
      clarifications: resolution.clarifications,
    });
  }
  trace('Agent', 'tool_preference_args', preferences);
  trace('Agent', 'system_prompt', { systemPrompt }, 12000);
  const tools = withSystemInputs(await getMcpChatTools(), preferences, input.userId);
  const agent = await createBookingConciergeAgent({ systemPrompt, tools });
  return runAgentStream({ ...input, agent });
};
