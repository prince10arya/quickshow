import { MEMORY_TYPE, type MemoryType, type MemoryWriterPort, type UserPreference } from './memory.types.js';
import { PREFERENCE_KEY, type PreferenceKey, type PreferenceSignal } from './preference-signal.parser.js';
import { MULTI_VALUED_PREFERENCE_KEYS } from './user-preference.repository.js';

interface MemoryTemplate {
  memoryType: MemoryType;
  importance: number;
  positive: (value: string) => string;
  negative: (value: string) => string;
}

export const MEMORY_TEMPLATES: Readonly<Record<PreferenceKey, MemoryTemplate>> = {
  [PREFERENCE_KEY.FORMAT]: {
    memoryType: MEMORY_TYPE.PREFERENCE,
    importance: 0.9,
    positive: (value) => `User prefers ${value} format movies.`,
    negative: (value) => `User dislikes ${value} format movies.`,
  },
  [PREFERENCE_KEY.GENRE]: {
    memoryType: MEMORY_TYPE.INTEREST,
    importance: 0.8,
    positive: (value) => `User prefers ${value} movies.`,
    negative: (value) => `User dislikes ${value} movies.`,
  },
  [PREFERENCE_KEY.TIME]: {
    memoryType: MEMORY_TYPE.PREFERENCE,
    importance: 0.7,
    positive: (value) => `User prefers ${value} shows.`,
    negative: (value) => `User dislikes ${value} shows.`,
  },
  [PREFERENCE_KEY.SEAT_POSITION]: {
    memoryType: MEMORY_TYPE.PREFERENCE,
    importance: 0.7,
    positive: (value) => `User prefers ${value}-row seats.`,
    negative: (value) => `User dislikes ${value}-row seats.`,
  },
};

export const memoryContent = (signal: Pick<PreferenceSignal, 'key' | 'value'> & { polarity?: PreferenceSignal['polarity'] }, polarity = signal.polarity ?? 'positive'): string => {
  const template = MEMORY_TEMPLATES[signal.key];
  return polarity === 'positive' ? template.positive(signal.value) : template.negative(signal.value);
};


/**
 * Before a single-valued preference changes ("back" -> "front"), deletes the memory sentence of the value it replaces,
 * so memory never says both. Call it before the preference is saved: afterwards the old row is no longer active.
 */
export const retireSupersededMemory = async (
  memories: Pick<MemoryWriterPort, 'deleteByContent'>,
  prefs: { getUserPreferences?(userId: string): Promise<UserPreference[]> },
  userId: string,
  key: PreferenceKey,
  newValue: string
): Promise<void> => {
  if (MULTI_VALUED_PREFERENCE_KEYS.has(key) || !prefs.getUserPreferences || !memories.deleteByContent) return;
  const template = MEMORY_TEMPLATES[key];
  for (const old of await prefs.getUserPreferences(userId)) {
    if (old.key === key && old.polarity === 'positive' && typeof old.value === 'string' && old.value !== newValue) {
      await memories.deleteByContent(userId, template.memoryType, memoryContent({ key, value: old.value }, 'positive'));
    }
  }
};
