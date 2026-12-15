import { logger } from '../../config/logger.js';
import type { BookingSessionService } from '../booking-sessions/booking-session.service.js';
import type { BookingSession } from '../booking-sessions/booking-session.types.js';
import type { ContextBuilder } from '../context/context.builder.js';
import type { ConversationSummaryService } from '../memory/memory.summary.js';
import type { MemoryExtractor } from '../memory/memory.extractor.js';
import type { UsageMessage } from './budget/budget.service.js';
import { toChatApiError } from './chat.errors.js';
import type { chatConversationService } from './chat-conversation.service.js';
import { cleanHistory } from './chat-conversation.service.js';
import type {
  AgentEmittedEvent,
  AgentRunResult,
  AgentRunner,
  ChatMessageResponse,
  ChatTurnInput,
  ChatTurnResult,
  LegacyBookingState,
} from './chat.types.js';
import type { LegacyConversation } from './conversation.types.js';
import { viewToLegacyConversation } from './conversation.mappers.js';

export const DEFAULT_ASSISTANT_REPLY = 'I am happy to help you with movie shows and bookings!';

export interface BudgetPort {
  /** Reserves the per-request budget; returns the month key to settle. Throws ApiError 429 BUDGET_EXCEEDED. */
  reserve(): Promise<string>;
  settle(month: string | null, messages: readonly UsageMessage[]): Promise<void>;
}

export interface ChatServiceDeps {
  conversations: Pick<
    typeof chatConversationService,
    'startTurn' | 'completeTurn' | 'getConversationView' | 'startNewConversation'
  >;
  bookingSessions: Pick<BookingSessionService, 'getOrCreateSession'>;
  contextBuilder: Pick<ContextBuilder, 'build'>;
  runAgent: AgentRunner;
  memoryExtractor: Pick<MemoryExtractor, 'extractAndPersist'>;
  summaries: Pick<ConversationSummaryService, 'summarizeIfNeeded'>;
  budget: BudgetPort;
}

interface TurnOptions {
  /** Text to store/return when the agent produced none (the non-streaming endpoint always answers). */
  fallbackMessage?: string;
  /** Map agent failures onto HTTP-friendly ApiErrors (429/503/502). The streaming path reports raw errors as SSE events. */
  mapAgentErrors?: boolean;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const toLegacyBookingState = (session: BookingSession | null): LegacyBookingState | null =>
  session ? { ...session, _id: session.id } : null;

/**
 * Orchestrates a chat turn independent of HTTP: budget -> conversation + user message -> booking session -> context ->
 * agent run -> assistant message + draft -> background memory extraction and summarisation.
 */
export class ChatService {
  private readonly background = new Set<Promise<unknown>>();

  constructor(private readonly deps: ChatServiceDeps) {}

  /** Streaming turn: `onEvent` receives token / tool / ui events while the agent runs. */
  streamTurn(input: ChatTurnInput, onEvent: (event: AgentEmittedEvent) => void): Promise<ChatTurnResult> {
    return this.executeTurn(input, onEvent, {});
  }

  /** Non-streaming turn (POST /messages). */
  async runTurn(input: ChatTurnInput): Promise<ChatMessageResponse> {
    const result = await this.executeTurn(input, () => undefined, {
      fallbackMessage: DEFAULT_ASSISTANT_REPLY,
      mapAgentErrors: true,
    });
    return { ...result, status: result.bookingSummary ? 'ready' : 'collecting' };
  }

  /** GET /conversation: the active conversation in the legacy shape, or null. */
  async getConversation(userId: string | null, conversationId?: string | null): Promise<LegacyConversation | null> {
    const view = await this.deps.conversations.getConversationView({ userId, conversationId });
    return view ? viewToLegacyConversation(view) : null;
  }

  /** POST /new: returns the id of a fresh conversation (earlier active ones of a signed-in user are closed). */
  async startNewConversation(userId: string | null): Promise<string> {
    return (await this.deps.conversations.startNewConversation(userId)).id;
  }

  /** Resolves when every background task (memory extraction, summarisation) started so far has finished. */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.background]);
  }

  private async executeTurn(
    input: ChatTurnInput,
    onEvent: (event: AgentEmittedEvent) => void,
    options: TurnOptions
  ): Promise<ChatTurnResult> {
    const { userId, message } = input;
    const month = await this.deps.budget.reserve();
    let usage: UsageMessage[] = [];

    try {
      // 1. Conversation, history (before this message) and the persisted user message
      const { conversation, history, userMessage } = await this.deps.conversations.startTurn({
        userId,
        conversationId: input.conversationId,
        message,
      });
      const conversationId = conversation.id;
      const effectiveHistory = history.length > 0 ? history : cleanHistory(input.guestHistory);

      // 2. Working memory (booking session) and the tiered agent context
      const bookingSession = await this.deps.bookingSessions.getOrCreateSession(userId, conversationId);
      const context = await this.deps.contextBuilder.build({ userId, conversationId, userMessage: message });
      context.bookingState = bookingSession;

      logger.info(
        `[Server:Chat] Delegating to the agent (conv: ${conversationId}, history: ${effectiveHistory.length} msgs)`
      );

      // 3. Run the agent
      let result: AgentRunResult;
      try {
        result = await this.deps.runAgent({
          message,
          history: effectiveHistory,
          onEvent,
          userId,
          conversationId,
          context,
          onUsage: (messages) => {
            usage = messages;
          },
        });
      } catch (error) {
        throw options.mapAgentErrors ? toChatApiError(error) : error;
      }

      const reply = result.message || options.fallbackMessage || '';

      // 4. Persist the assistant message and the conversation draft atomically
      await this.deps.conversations.completeTurn({
        conversationId,
        content: reply,
        widgets: result.generativeWidgets,
        bookingSummary: result.bookingSummary,
      });

      // 5. Post-response memory extraction and summarisation (never block or fail the turn)
      if (userId) {
        this.runInBackground(
          'Memory extraction',
          this.deps.memoryExtractor.extractAndPersist({
            userId,
            conversationId,
            messageId: userMessage.id,
            text: message,
          })
        );
      }
      this.runInBackground('Summary update', this.deps.summaries.summarizeIfNeeded(conversationId));

      logger.info(
        `[Server:Chat] Turn finished for conv: ${conversationId} | chars: ${reply.length} | widgets: ${result.generativeWidgets.length}`
      );

      return {
        conversationId,
        message: reply,
        bookingSummary: result.bookingSummary,
        generativeWidgets: result.generativeWidgets,
        bookingState: toLegacyBookingState(result.bookingState),
      };
    } finally {
      await this.deps.budget.settle(month, usage);
    }
  }

  private runInBackground(label: string, task: Promise<unknown>): void {
    const tracked = task
      .catch((error: unknown) => logger.warn(`[Server:Chat] ${label} error: ${errorMessage(error)}`))
      .finally(() => this.background.delete(tracked));
    this.background.add(tracked);
  }
}
