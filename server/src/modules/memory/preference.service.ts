import { randomUUID } from 'node:crypto';
import { ApiError } from '../../utils/api-error.js';
import { MEMORY_TEMPLATES, memoryContent, retireSupersededMemory } from './preference-memory.js';
import { memoryRepository } from './memory.repository.js';
import type { MemoryWriterPort, UserPreference } from './memory.types.js';
import { preferenceEventRepository } from './preference-event.repository.js';
import type { PreferenceEventRepositoryPort } from './preference-learning.types.js';
import { validatePreference } from './preference-validator.js';
import { userPreferenceRepository } from './user-preference.repository.js';
import type { SetPreferenceBody } from './preference.schema.js';

/** What the user sees of a saved preference. Never the evidence behind it. */
export interface PreferenceView {
  id: string;
  key: string;
  value: unknown;
  polarity: UserPreference['polarity'];
  source: UserPreference['source'];
  updatedAt: Date;
}

const toView = ({ _id, key, value, polarity, source, updatedAt }: UserPreference): PreferenceView => ({
  id: _id,
  key,
  value,
  polarity,
  source,
  updatedAt,
});

type PreferenceStore = Pick<typeof userPreferenceRepository, 'getUserPreferences' | 'upsertPreference' | 'deleteById'>;
type MemoryStore = MemoryWriterPort & Pick<typeof memoryRepository, 'deleteByContent'>;

/** The user's own view of saved preferences: inspect, correct, remove. All of it is scoped to the signed-in user. */
export class PreferenceService {
  constructor(
    private readonly prefs: PreferenceStore = userPreferenceRepository,
    private readonly memories: MemoryStore = memoryRepository,
    private readonly events: PreferenceEventRepositoryPort = preferenceEventRepository
  ) {}

  async list(userId: string): Promise<PreferenceView[]> {
    return (await this.prefs.getUserPreferences(userId)).map(toView);
  }

  /** Saves what the user typed as an explicit preference, replacing a conflicting one. @throws ApiError 400 on an invalid value. */
  async set(userId: string, input: SetPreferenceBody): Promise<PreferenceView> {
    const { key, value } = validatePreference(input.key, input.value);
    await retireSupersededMemory(this.memories, this.prefs, userId, key, value).catch(() => undefined);
    const saved = await this.prefs.upsertPreference({ userId, key, value, polarity: input.polarity, source: 'explicit', confidence: 1 });
    if (!saved) throw ApiError.of('BAD_REQUEST', { message: 'The preference could not be saved.' });

    const template = MEMORY_TEMPLATES[key];
    const opposite = input.polarity === 'positive' ? 'negative' : 'positive';
    await this.memories.deleteByContent?.(userId, template.memoryType, memoryContent({ key, value }, opposite));
    await this.memories.upsertByContent({
      userId,
      type: template.memoryType,
      content: memoryContent({ key, value }, input.polarity),
      source: 'explicit',
      confidence: 1,
      importance: template.importance,
    });
    await this.log(userId, 'set', key, value, input.polarity, 1);
    return toView(saved);
  }

  /** @throws ApiError 404 when the preference is not this user's. */
  async remove(userId: string, id: string): Promise<void> {
    const removed = await this.prefs.deleteById(userId, id);
    if (!removed) throw ApiError.of('NOT_FOUND', { message: 'Preference not found' });

    const template = MEMORY_TEMPLATES[removed.key as keyof typeof MEMORY_TEMPLATES];
    if (template && typeof removed.value === 'string') {
      for (const polarity of ['positive', 'negative'] as const) {
        await this.memories.deleteByContent?.(userId, template.memoryType, memoryContent({ key: removed.key as never, value: removed.value }, polarity));
      }
    }
    await this.log(userId, 'removed', removed.key, String(removed.value), removed.polarity, 0);
  }

  /** The record that the user changed their memory. Best effort: the change itself has already happened. */
  private async log(userId: string, action: 'set' | 'removed', key: string, value: string, polarity: 'positive' | 'negative', baseWeight: number) {
    await this.events
      .record({
        userId,
        eventType: 'preference_corrected',
        key,
        value,
        evidenceSource: 'explicit_permanent',
        scope: 'permanent',
        polarity,
        baseWeight,
        context: { action, via: 'api' },
        idempotencyKey: `api-${action}-${randomUUID()}`,
      })
      .catch(() => undefined);
  }
}

export const preferenceService = new PreferenceService();
