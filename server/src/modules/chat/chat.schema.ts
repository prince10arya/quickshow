import { z } from 'zod';

const historyItemSchema = z.object({
  role: z.enum(['user', 'assistant'], { error: 'History role must be user or assistant.' }),
  content: z.string().max(2000, 'History message content cannot exceed 2000 characters.'),
});

/** Empty strings and null mean "no conversation yet" (the client sends them for fresh chats). */
const optionalConversationId = z
  .union([z.uuid({ error: 'Invalid conversation ID format.' }), z.literal(''), z.null()])
  .optional()
  .transform((value) => value || undefined);

export const chatMessageBodySchema = z.object({
  message: z
    .string({ error: 'Message is required.' })
    .trim()
    .min(1, 'Message must be between 1 and 1000 characters.')
    .max(1000, 'Message must be between 1 and 1000 characters.'),
  conversationId: optionalConversationId,
  guestHistory: z.array(historyItemSchema).max(20, 'Guest history must be an array with at most 20 items.').optional(),
});

/** GET /conversation takes an optional conversation id; anything that is not a uuid is simply ignored (latest chat). */
export const conversationQuerySchema = z.object({
  conversationId: z
    .string()
    .optional()
    .transform((value) => value || undefined),
});

export const chatMessageSchemas = { body: chatMessageBodySchema };
export const getConversationSchemas = { query: conversationQuerySchema };

export type ChatMessageBody = z.infer<typeof chatMessageBodySchema>;
export type ConversationQuery = z.infer<typeof conversationQuerySchema>;
