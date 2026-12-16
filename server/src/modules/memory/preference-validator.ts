import { ApiError } from '../../utils/api-error.js';
import { PREFERENCE_KEY, type PreferenceKey } from './preference-signal.parser.js';

/** Allowed values per key. `null` means free text, checked by `FREE_TEXT_VALUE`. */
export const PREFERENCE_VALUES = {
  [PREFERENCE_KEY.FORMAT]: ['IMAX', '3D', '4DX', '2D', 'DOLBY'],
  [PREFERENCE_KEY.TIME]: ['morning', 'afternoon', 'evening', 'night'],
  [PREFERENCE_KEY.SEAT_POSITION]: ['front', 'middle', 'back'],
  [PREFERENCE_KEY.GENRE]: null,
} as const satisfies Record<PreferenceKey, readonly string[] | null>;

export type PreferenceValue<K extends PreferenceKey> = (typeof PREFERENCE_VALUES)[K] extends readonly (infer V)[] ? V : string;

const FREE_TEXT_VALUE = /^[a-z][a-z -]{0,38}[a-z]$/;

export const isPreferenceKey = (key: string): key is PreferenceKey => Object.hasOwn(PREFERENCE_VALUES, key);

/**
 * Returns the canonical value for a key, or throws 400. Case and spacing are forgiven ("Back" -> "back", "imax" -> "IMAX").
 * Unknown keys are refused: only keys the system understands may become memory.
 */
export const validatePreference = (key: string, value: unknown): { key: PreferenceKey; value: string } => {
  if (!isPreferenceKey(key)) throw ApiError.of('VALIDATION_FAILED', { message: `Unknown preference "${key.slice(0, 40)}"` });
  if (typeof value !== 'string') throw ApiError.of('VALIDATION_FAILED', { message: `${key} must be text` });

  const clean = value.trim().replace(/\s+/g, ' ');
  const allowed: readonly string[] | null = PREFERENCE_VALUES[key];
  if (allowed) {
    const match = allowed.find((candidate) => candidate.toLowerCase() === clean.toLowerCase());
    if (!match) throw ApiError.of('VALIDATION_FAILED', { message: `${key} must be one of: ${allowed.join(', ')}` });
    return { key, value: match };
  }
  const lower = clean.toLowerCase();
  if (!FREE_TEXT_VALUE.test(lower)) throw ApiError.of('VALIDATION_FAILED', { message: `${key} must be 2 to 40 letters` });
  return { key, value: lower };
};
