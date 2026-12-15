import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { createAgent } from 'langchain';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { ApiError } from '../../../utils/api-error.js';
import { CHAT_CONFIG } from '../chat.config.js';
import { buildSystemPrompt } from '../prompts/system-prompt.js';
import { getMcpChatTools } from './mcp-client.js';

export type ChatProvider = 'ollama' | 'nvidia';

export const ASSISTANT_UNAVAILABLE_CODE = 'ASSISTANT_UNAVAILABLE';

export interface AgentInputMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentStreamOptions {
  version: 'v2';
  recursionLimit: number;
}

/** The slice of a LangChain agent the stream handler needs (lets tests stub it with a fake event stream). */
export interface StreamingAgent {
  provider?: ChatProvider | undefined;
  modelName?: string | undefined;
  streamEvents(
    input: { messages: AgentInputMessage[] },
    options: AgentStreamOptions
  ): Promise<AsyncIterable<unknown>> | AsyncIterable<unknown>;
}

export interface BookingConciergeAgent extends StreamingAgent {
  provider: ChatProvider;
  modelName: string;
}

export interface CreateAgentOptions {
  modelName?: string | undefined;
  /** Force a provider; defaults to USE_OLLAMA / CHAT_PROVIDER. */
  useOllama?: boolean | undefined;
  systemPrompt?: string | undefined;
  /** Tools to give the agent. Defaults to the tools discovered from `mcp-tools-service` over MCP. */
  tools?: StructuredToolInterface[] | undefined;
}

const shouldUseOllama = (useOllama: boolean | undefined): boolean => {
  if (typeof useOllama === 'boolean') return useOllama;
  if (env.USE_OLLAMA !== undefined) return env.USE_OLLAMA === 'true';
  return env.CHAT_PROVIDER?.toLowerCase() === 'ollama';
};

interface BuiltModel {
  model: BaseChatModel;
  modelName: string;
}

const buildOllamaModel = async (modelName: string): Promise<BuiltModel> => {
  const { ChatOllama } = await import('@langchain/ollama');
  const ollamaModelName = env.OLLAMA_MODEL || (modelName && !modelName.includes('/') ? modelName : 'gemma4:latest');
  const baseUrl = env.OLLAMA_BASE_URL || 'http://localhost:11434';
  logger.info(`[Server:Agent] Invoking Ollama model: "${ollamaModelName}" at ${baseUrl}`);
  return {
    model: new ChatOllama({ model: ollamaModelName, baseUrl, temperature: CHAT_CONFIG.TEMPERATURE }),
    modelName: ollamaModelName,
  };
};

const buildNvidiaModel = async (modelName: string): Promise<BuiltModel> => {
  const { ChatOpenAI } = await import('@langchain/openai');
  const apiKey = env.NVIDIA_API_KEY;
  if (!apiKey) {
    throw ApiError.of(ASSISTANT_UNAVAILABLE_CODE, { message: 'The booking assistant is not configured (missing NVIDIA_API_KEY).' });
  }

  const baseURL = env.NVIDIA_BASE_URL || env.OPENROUTER_BASE_URL || 'https://integrate.api.nvidia.com/v1';
  const nvidiaModelName =
    env.NVIDIA_MODEL || (modelName && modelName !== 'gemma4:latest' ? modelName : 'deepseek-ai/deepseek-v4.1-flash');
  logger.info(`[Server:Agent] Invoking NVIDIA model: "${nvidiaModelName}" at ${baseURL}`);
  return {
    model: new ChatOpenAI({
      model: nvidiaModelName,
      temperature: CHAT_CONFIG.TEMPERATURE,
      maxTokens: 1024,
      apiKey,
      configuration: { baseURL },
    }),
    modelName: nvidiaModelName,
  };
};

/** `{ role, content }` pairs are valid LangChain message-likes; this names the conversion in one place. */
const toLangChainMessage = ({ role, content }: AgentInputMessage): [AgentInputMessage['role'], string] => [role, content];

/** Builds the booking concierge agent: an LLM (Ollama or NVIDIA) wired to the MCP chat tools. */
export const createBookingConciergeAgent = async ({
  modelName = CHAT_CONFIG.DEFAULT_MODEL,
  useOllama,
  systemPrompt,
  tools,
}: CreateAgentOptions = {}): Promise<BookingConciergeAgent> => {
  const provider: ChatProvider = shouldUseOllama(useOllama) ? 'ollama' : 'nvidia';
  const { model, modelName: activeModelName } =
    provider === 'ollama' ? await buildOllamaModel(modelName) : await buildNvidiaModel(modelName);

  const agent = createAgent({
    model,
    tools: tools ?? (await getMcpChatTools()),
    systemPrompt: systemPrompt || buildSystemPrompt(),
  });

  return {
    provider,
    modelName: activeModelName,
    streamEvents: (input, options) => agent.streamEvents({ messages: input.messages.map(toLangChainMessage) }, options),
  };
};
