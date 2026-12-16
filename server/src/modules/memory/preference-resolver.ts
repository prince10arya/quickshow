/**
 * Pure conflict resolver: which preferences apply right now.
 *
 * Priority, strongest first:
 *   1. current instruction (this message, then this booking's temporary preferences)
 *   2. stored explicit preference
 *   3. stored implicit preference that is active
 *   4. candidate preference
 * Within a tier the latest statement wins. A tie between incompatible statements is not guessed: it becomes a clarification.
 * Resolution never writes anything, so a temporary override leaves permanent memory untouched.
 * Live availability and booking rules are enforced by the booking tools, not here.
 */
import type { UserPreference } from './memory.types.js';
import type { PreferencePolarity } from './preference-learning.types.js';
import { MULTI_VALUED_PREFERENCE_KEYS } from './user-preference.repository.js';

export interface PreferenceClaim {
  key: string;
  value: string;
  polarity: PreferencePolarity;
}

export type PreferenceTier = 'current_instruction' | 'explicit' | 'implicit' | 'candidate';

const TIER_RANK = { current_instruction: 1, explicit: 2, implicit: 3, candidate: 4 } as const satisfies Record<PreferenceTier, number>;

export type StoredClaim = PreferenceClaim & Pick<UserPreference, 'source' | 'status' | 'updatedAt'>;
export type SessionClaim = PreferenceClaim & { recordedAt: string };

export interface ResolveInput {
  /** What the user is saying in the message being answered, any scope. */
  current?: readonly PreferenceClaim[];
  /** This booking's temporary preferences (working memory). */
  session?: readonly SessionClaim[];
  /** The user's saved preferences. */
  stored?: readonly StoredClaim[];
}

export interface ResolvedPreference extends PreferenceClaim {
  tier: PreferenceTier;
  /** Lower-priority statements this one replaced for now. They stay saved. */
  overrides: readonly PreferenceClaim[];
}

export interface ConflictClarification {
  key: string;
  values: readonly string[];
}

export interface Resolution {
  resolved: readonly ResolvedPreference[];
  clarifications: readonly ConflictClarification[];
}

interface Candidate extends PreferenceClaim {
  tier: PreferenceTier;
  /** Larger is newer. */
  at: number;
}

const NOW = Number.POSITIVE_INFINITY;

const candidatesFrom = ({ current = [], session = [], stored = [] }: ResolveInput): Candidate[] => [
  ...current.map((c): Candidate => ({ ...c, tier: 'current_instruction', at: NOW })),
  ...session.map((c): Candidate => ({ ...c, tier: 'current_instruction', at: Date.parse(c.recordedAt) || 0 })),
  ...stored.flatMap((c): Candidate[] => {
    const at = c.updatedAt.getTime();
    if (c.status === 'candidate') return [{ ...c, tier: 'candidate', at }];
    if (c.status !== 'active') return [];
    return [{ ...c, tier: c.source === 'explicit' ? 'explicit' : 'implicit', at }];
  }),
];

/** Two statements in the same tier made at the same moment cannot be ordered, so the clash is not guessed. */
const isTie = (a: Candidate, b: Candidate) => a.tier === b.tier && a.at === b.at;

const resolveKey = (key: string, claims: Candidate[]): { resolved: ResolvedPreference[]; conflict: string[] | null } => {
  const multi = MULTI_VALUED_PREFERENCE_KEYS.has(key);
  // Strongest tier first, newest first inside a tier.
  const ordered = [...claims].sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier] || b.at - a.at);

  const decided = new Map<string, Candidate>();
  const losers: Candidate[] = [];
  let single: Candidate | null = null;

  for (const claim of ordered) {
    const sameValue = decided.get(claim.value);
    const rival = sameValue ?? (claim.polarity === 'positive' && !multi ? single : null);
    if (rival && !(sameValue && sameValue.polarity === claim.polarity)) {
      if (isTie(rival, claim)) return { resolved: [], conflict: [...new Set([rival.value, claim.value])].sort() };
      losers.push(claim);
      continue;
    }
    if (sameValue) continue; // the same statement again
    decided.set(claim.value, claim);
    if (claim.polarity === 'positive' && !multi) single = claim;
  }

  const resolved = [...decided.values()].map(({ value, polarity, tier }): ResolvedPreference => ({
    key,
    value,
    polarity,
    tier,
    overrides: losers
      .filter((l) => l.value === value || (polarity === 'positive' && !multi && l.polarity === 'positive'))
      .map((l) => ({ key, value: l.value, polarity: l.polarity })),
  }));
  return { resolved, conflict: null };
};

export const resolvePreferences = (input: ResolveInput): Resolution => {
  const byKey = new Map<string, Candidate[]>();
  for (const candidate of candidatesFrom(input)) byKey.set(candidate.key, [...(byKey.get(candidate.key) ?? []), candidate]);

  const resolved: ResolvedPreference[] = [];
  const clarifications: ConflictClarification[] = [];
  for (const [key, claims] of [...byKey].sort(([a], [b]) => a.localeCompare(b))) {
    const result = resolveKey(key, claims);
    if (result.conflict) clarifications.push({ key, values: result.conflict });
    else resolved.push(...result.resolved);
  }
  return { resolved, clarifications };
};
