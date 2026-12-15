import { logger } from '../../config/logger.js';
import { memoryRepository } from './memory.repository.js';
import { userPreferenceRepository } from './user-preference.repository.js';
import {
  MEMORY_TYPE,
  type ExtractedPreference,
  type MemoryType,
  type MemoryWriterPort,
  type UserPreferenceRepositoryPort,
} from './memory.types.js';

const NOISE_WORDS: ReadonlySet<string> = new Set([
  'ok',
  'okay',
  'thanks',
  'thank you',
  'yes',
  'no',
  'sure',
  'show me',
  'hi',
  'hello',
  'hey',
  'cool',
  'got it',
  'great',
]);

interface PreferenceRule {
  key: string;
  pattern: RegExp;
  /** Maps the captured group to the stored value. */
  toValue: (captured: string) => string;
  memoryType: MemoryType;
  toContent: (value: string) => string;
  importance: number;
}

const RULES: readonly PreferenceRule[] = [
  {
    // Format preferences (IMAX, 3D, 2D, 4DX)
    key: 'preferred_format',
    pattern: /\b(?:always|prefer|only watch in|like)\s+(imax|3d|4dx|2d|dolby)\b/,
    toValue: (captured) => captured.toUpperCase(),
    memoryType: MEMORY_TYPE.PREFERENCE,
    toContent: (value) => `User prefers ${value} format movies.`,
    importance: 0.9,
  },
  {
    // Genre preferences
    key: 'preferred_genre',
    pattern: /\b(?:love|prefer|favorite genre is|into)\s+(sci-fi|action|comedy|horror|drama|romance|thriller|anime)\b/,
    toValue: (captured) => captured,
    memoryType: MEMORY_TYPE.INTEREST,
    toContent: (value) => `User prefers ${value} movies.`,
    importance: 0.8,
  },
  {
    // Time-of-day preferences
    key: 'preferred_time',
    pattern: /\b(?:prefer|usually watch|like)\s+(morning|afternoon|evening|night)\s+(?:shows|movies)?\b/,
    toValue: (captured) => captured,
    memoryType: MEMORY_TYPE.PREFERENCE,
    toContent: (value) => `User prefers ${value} shows.`,
    importance: 0.7,
  },
];

export interface ExtractParams {
  userId: string;
  conversationId?: string | null;
  messageId?: string | null;
  text: string;
}

export interface MemoryExtractorDeps {
  prefRepo?: UserPreferenceRepositoryPort;
  memRepo?: MemoryWriterPort;
}

export class MemoryExtractor {
  private readonly prefRepo: UserPreferenceRepositoryPort;
  private readonly memRepo: MemoryWriterPort;

  constructor({ prefRepo = userPreferenceRepository, memRepo = memoryRepository }: MemoryExtractorDeps = {}) {
    this.prefRepo = prefRepo;
    this.memRepo = memRepo;
  }

  /** Whether a message is conversational filler that should never be stored. */
  isNoise(text: string | null | undefined): boolean {
    if (!text || typeof text !== 'string') return true;
    const clean = text.trim().toLowerCase().replace(/[!.?]/g, '');
    return clean.length < 3 || NOISE_WORDS.has(clean);
  }

  /**
   * Extract explicit preferences from a user message and persist them (preference row + memory row).
   * Only stable, relevant information is stored. Repeating the same statement refreshes the existing memory instead of
   * adding a duplicate.
   */
  async extractAndPersist({ userId, conversationId, messageId, text }: ExtractParams): Promise<ExtractedPreference[]> {
    if (!userId || !text || this.isNoise(text)) return [];

    logger.info(
      `[Server:Memory] memory_extraction_started | user: user:${userId.slice(-6)} | text: "${text.slice(0, 40)}${text.length > 40 ? '...' : ''}"`
    );

    const lower = text.toLowerCase();
    const extracted: ExtractedPreference[] = [];

    for (const rule of RULES) {
      const captured = rule.pattern.exec(lower)?.[1];
      if (!captured) continue;

      const value = rule.toValue(captured);
      const pref: ExtractedPreference = { key: rule.key, value, source: 'explicit', confidence: 1.0 };

      await this.prefRepo.upsertPreference({ userId, ...pref });
      await this.memRepo.upsertByContent({
        userId,
        conversationId: conversationId ?? null,
        sourceMessageId: messageId ?? null,
        type: rule.memoryType,
        content: rule.toContent(value),
        source: 'explicit',
        confidence: 1.0,
        importance: rule.importance,
      });

      logger.info(
        `[Server:Memory] memory_created | user: user:${userId.slice(-6)} | key: ${pref.key} | val: ${pref.value} (${pref.source})`
      );
      extracted.push(pref);
    }

    return extracted;
  }
}

export const memoryExtractor = new MemoryExtractor();
