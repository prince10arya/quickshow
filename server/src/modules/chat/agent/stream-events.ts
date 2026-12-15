import type { UsageMessage } from '../budget/budget.service.js';

/** Narrow views over the LangChain `streamEvents` (v2) events the chat flow cares about. */
export type AgentStreamEvent =
  | { kind: 'model_start' }
  | { kind: 'model_stream'; text: string }
  | { kind: 'tool_start'; name: string; runId: string | null; input: unknown }
  | { kind: 'tool_end'; name: string; runId: string | null; output: unknown }
  | { kind: 'chain_end'; messages: UsageMessage[] };

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Text of a streamed chunk: a plain string, or an array of strings / `{ text }` blocks. */
export const chunkText = (chunk: unknown): string => {
  if (!isRecord(chunk)) return '';
  const { content } = chunk;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part: unknown) => (typeof part === 'string' ? part : isRecord(part) ? (asString(part.text) ?? '') : ''))
    .join('');
};

/** Keeps only the token usage of a message (the budget settlement needs nothing else). */
const toUsageMessage = (message: unknown): UsageMessage => {
  const usage = isRecord(message) && isRecord(message.usage_metadata) ? message.usage_metadata : null;
  if (!usage) return {};
  const input = usage.input_tokens;
  const output = usage.output_tokens;
  return {
    usage_metadata: {
      ...(typeof input === 'number' ? { input_tokens: input } : {}),
      ...(typeof output === 'number' ? { output_tokens: output } : {}),
    },
  };
};

/** Maps a raw LangChain event onto the union above; unknown or malformed events become null (ignored). */
export const parseAgentEvent = (raw: unknown): AgentStreamEvent | null => {
  if (!isRecord(raw)) return null;
  const data = isRecord(raw.data) ? raw.data : {};
  const name = asString(raw.name) ?? 'unknown_tool';
  const runId = asString(raw.run_id);

  switch (raw.event) {
    case 'on_chat_model_start':
      return { kind: 'model_start' };
    case 'on_chat_model_stream':
      return { kind: 'model_stream', text: chunkText(data.chunk) };
    case 'on_tool_start':
      return { kind: 'tool_start', name, runId, input: data.input };
    case 'on_tool_end':
      return { kind: 'tool_end', name, runId, output: data.output };
    case 'on_chain_end': {
      const messages = isRecord(data.output) ? data.output.messages : undefined;
      return Array.isArray(messages) ? { kind: 'chain_end', messages: messages.map(toUsageMessage) } : null;
    }
    default:
      return null;
  }
};

const MAX_UNWRAP_DEPTH = 5;

/**
 * Tool outputs arrive wrapped (ToolMessage -> `content` -> `[{ text }]` -> JSON string). Unwraps up to a few levels
 * and parses the JSON payload; returns whatever could not be unwrapped further.
 */
export const extractJsonPayload = (raw: unknown): unknown => {
  let current: unknown = raw;
  for (let depth = 0; depth < MAX_UNWRAP_DEPTH; depth += 1) {
    if (!current) break;
    if (typeof current === 'object') {
      if (Array.isArray(current)) {
        const first: unknown = current[0];
        if (isRecord(first) && first.text) {
          current = first.text;
          continue;
        }
      } else if ('content' in current) {
        current = (current as { content: unknown }).content;
        continue;
      } else if (typeof (current as { text?: unknown }).text === 'string') {
        current = (current as { text: string }).text;
        continue;
      }
    }
    if (typeof current === 'string') {
      try {
        current = JSON.parse(current);
        continue;
      } catch {
        break;
      }
    }
    break;
  }
  return current;
};
