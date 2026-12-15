import type { Request, Response } from 'express';
import { logger } from '../../config/logger.js';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { chatService } from './chat.composition.js';
import type { ChatService } from './chat.service.js';
import { toStreamErrorEvent } from './chat.errors.js';
import { chatMessageSchemas, getConversationSchemas } from './chat.schema.js';
import { openSseStream } from './chat.sse.js';

const userLabel = (userId: string | null): string => (userId ? `user:${userId.slice(-6)}` : 'guest');

const preview = (message: string): string => `"${message.slice(0, 50)}${message.length > 50 ? '...' : ''}"`;

/** HTTP translation only: parse, call the chat service, write JSON / SSE. */
export const createChatController = (chat: Pick<ChatService, 'streamTurn' | 'runTurn' | 'getConversation' | 'startNewConversation'>) => ({
  /** POST /api/chat/stream: SSE stream of token / tool_start / tool_end / ui events, then `done` and `[DONE]`. */
  async stream(req: Request, res: Response): Promise<void> {
    const { message, conversationId, guestHistory } = getValidated<typeof chatMessageSchemas>(req).body;
    const userId = req.user?.sub ?? null;
    logger.info(
      `[Server:Chat] POST /api/chat/stream | ${userLabel(userId)} | conv: ${conversationId ?? 'new'} | msg: ${preview(message)}`
    );

    const sse = openSseStream(res);
    try {
      const result = await chat.streamTurn({ userId, message, conversationId, guestHistory }, (event) =>
        sse.send(event)
      );
      sse.send({ type: 'done', ...result });
    } catch (error) {
      logger.error(`[Server:Chat] Stream error: ${error instanceof Error ? error.message : String(error)}`);
      sse.send(toStreamErrorEvent(error));
    } finally {
      sse.close();
    }
  },

  /** POST /api/chat/messages: the same turn without streaming. */
  async sendMessage(req: Request, res: Response): Promise<void> {
    const { message, conversationId, guestHistory } = getValidated<typeof chatMessageSchemas>(req).body;
    const userId = req.user?.sub ?? null;
    logger.info(
      `[Server:Chat] POST /api/chat/messages | ${userLabel(userId)} | conv: ${conversationId ?? 'new'} | msg: ${preview(message)}`
    );

    const response = await chat.runTurn({ userId, message, conversationId, guestHistory });
    res.json({ success: true, ...response });
  },

  /** GET /api/chat/conversation */
  async getConversation(req: Request, res: Response): Promise<void> {
    const userId = req.user?.sub ?? null;
    const { conversationId } = getValidated<typeof getConversationSchemas>(req).query;
    const conversation = await chat.getConversation(userId, conversationId);
    res.json({ success: true, conversation });
  },

  /** POST /api/chat/new */
  async newConversation(req: Request, res: Response): Promise<void> {
    const userId = req.user?.sub ?? null;
    const conversationId = await chat.startNewConversation(userId);
    res.json({ success: true, conversationId });
  },
});

export type ChatController = ReturnType<typeof createChatController>;

export const chatController: ChatController = createChatController(chatService);
