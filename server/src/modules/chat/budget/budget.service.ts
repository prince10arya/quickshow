import { logger } from '../../../config/logger.js';
import { ApiError } from '../../../utils/api-error.js';
import { CHAT_CONFIG } from '../chat.config.js';
import { aiUsageRepository } from './ai-usage.repository.js';

/** Minimal shape of a LangChain AI message that carries token usage. */
export interface UsageMessage {
  usage_metadata?: { input_tokens?: number; output_tokens?: number } | undefined;
}

export const BUDGET_EXCEEDED_CODE = 'BUDGET_EXCEEDED';

/** 'YYYY-MM' (UTC), the `ai_usage.month` primary key. */
export const currentMonthKey = (now: Date = new Date()): string => now.toISOString().slice(0, 7);

/** Cost in USD for the given token counts at the configured per-million prices. */
export const calculateCostUsd = (inputTokens: number, outputTokens: number): number =>
  (inputTokens / 1_000_000) * CHAT_CONFIG.INPUT_USD_PER_MILLION +
  (outputTokens / 1_000_000) * CHAT_CONFIG.OUTPUT_USD_PER_MILLION;

const budgetExceeded = (): ApiError =>
  new ApiError(429, 'The assistant has reached its monthly usage limit.', BUDGET_EXCEEDED_CODE);

/**
 * Reserves the per-request budget (REQUEST_RESERVE_USD) atomically against the monthly cap.
 * Returns the month key to hand to `settleBudget`.
 * @throws ApiError 429 with code `BUDGET_EXCEEDED` when the cap would be exceeded.
 * Infrastructure failures are logged and fail open (the request proceeds), as before.
 */
export const reserveBudget = async (): Promise<string> => {
  const month = currentMonthKey();
  try {
    const reserved = await aiUsageRepository.tryReserve(
      month,
      CHAT_CONFIG.REQUEST_RESERVE_USD,
      CHAT_CONFIG.MONTHLY_BUDGET_USD
    );
    if (!reserved) throw budgetExceeded();
    return month;
  } catch (error) {
    if (error instanceof ApiError && error.code === BUDGET_EXCEEDED_CODE) throw error;
    logger.warn(`Budget reserve check skipped: ${(error as Error).message}`);
    return month;
  }
};

/** Refunds the unused part of the reservation once real token usage is known. Never throws. */
export const settleBudget = async (month: string | null, messages: readonly UsageMessage[] = []): Promise<void> => {
  try {
    const usage = messages.reduce(
      (total, message) => ({
        input: total.input + (message.usage_metadata?.input_tokens ?? 0),
        output: total.output + (message.usage_metadata?.output_tokens ?? 0),
      }),
      { input: 0, output: 0 }
    );
    const actual = calculateCostUsd(usage.input, usage.output);
    const refund = Math.max(0, CHAT_CONFIG.REQUEST_RESERVE_USD - actual);
    if (refund > 0 && month) await aiUsageRepository.refund(month, refund);
  } catch (error) {
    logger.warn(`Budget settle error (ignored): ${(error as Error).message}`);
  }
};
