/**
 * Pure parser: turns one user message into structured preference signals (key, value, polarity, scope).
 *
 * It is deliberately conservative. A mention only becomes a signal when the wording shows a preference
 * ("I always prefer…", "I don't like…") or a request for this booking ("book imax tonight"). Everything else is ignored.
 * - Permanent: a clear long-term statement. Safe to store as a preference.
 * - Session: a one-off request or an override ("today", "for my friend"). Belongs to working memory only.
 * - Ambiguous: a bare "I like…". Reported, never stored as permanent.
 * - Retraction: "forget about horror", "remove imax from my preferences". Asks to delete what was saved.
 */

export const PREFERENCE_KEY = {
  FORMAT: 'preferred_format',
  GENRE: 'preferred_genre',
  TIME: 'preferred_time',
  SEAT_POSITION: 'preferred_seat_position',
} as const;
export type PreferenceKey = (typeof PREFERENCE_KEY)[keyof typeof PREFERENCE_KEY];

export type PreferencePolarity = 'positive' | 'negative';
export type PreferenceScope = 'permanent' | 'session';

export interface PreferenceSignal {
  key: PreferenceKey;
  value: string;
  polarity: PreferencePolarity;
  scope: PreferenceScope;
  /** Extraction confidence (how sure the parser is that this is what the user said). */
  confidence: number;
  /** The clause the signal came from, trimmed. Never log it: it is user text. */
  evidence: string;
}

export interface AmbiguousSignal {
  key: PreferenceKey;
  value: string;
  polarity: PreferencePolarity;
  reason: 'weak_verb';
  evidence: string;
}

export interface PreferenceRetraction {
  key: PreferenceKey;
  value: string;
}

export interface ParsedPreferences {
  signals: PreferenceSignal[];
  ambiguous: AmbiguousSignal[];
  retractions: PreferenceRetraction[];
  /** The booking is for someone else ("for my friend"), so it says nothing about the user's own taste. */
  forOther: boolean;
}

interface MentionRule {
  key: PreferenceKey;
  /** Global pattern over the lower-cased clause; group 1 is the raw value. */
  pattern: RegExp;
  toValue: (raw: string) => string;
}

const MENTION_RULES: readonly MentionRule[] = [
  { key: PREFERENCE_KEY.FORMAT, pattern: /\b(imax|3d|4dx|2d|dolby)\b/g, toValue: (raw) => raw.toUpperCase() },
  {
    key: PREFERENCE_KEY.GENRE,
    pattern: /\b(sci[- ]?fi|action|comedy|horror|drama|romance|thriller|anime)\b/g,
    toValue: (raw) => (/^sci/.test(raw) ? 'sci-fi' : raw),
  },
  {
    key: PREFERENCE_KEY.TIME,
    pattern: /\b(morning|afternoon|evening|night)\s+(?:shows?|movies?|screenings?|slots?|timings?|showtimes?)\b/g,
    toValue: (raw) => raw,
  },
  {
    key: PREFERENCE_KEY.SEAT_POSITION,
    pattern: /\b(front|back|rear|middle)[\s-]+(?:rows?|seats?)\b/g,
    toValue: (raw) => (raw === 'rear' ? 'back' : raw),
  },
];

const CLAUSE_SPLIT = /[.;!?\n]+|,?\s+(?:but|however|although|though|while)\s+|,\s*and\s+(?=i\b|also\b|today\b)/i;

const TEMPORARY_CUE =
  /\b(?:today|tonight|tomorrow|this (?:time|once|evening|weekend|afternoon|morning)|just (?:this|for)|for now|right now|this once|for this (?:booking|show|movie|time)|for (?:my|a|the|our) (?:friends?|wife|husband|mom|mother|dad|father|kids?|son|daughter|parents|family|girlfriend|boyfriend|colleagues?|brother|sister|date|group|team))\b/;

const NEGATION = /\b(?:don'?t|do not|doesn'?t|did not|didn'?t|never|not|no more|hate|hates|dislike|dislikes|avoid|can'?t stand|cannot stand|without)\b/;

const FOR_OTHER =
  /\bfor (?:my|a|the|our) (?:friends?|wife|husband|mom|mother|dad|father|kids?|son|daughter|parents|family|girlfriend|boyfriend|colleagues?|brother|sister|date|group|team)\b/;

const INDIFFERENCE = /\b(?:don'?t|do not|doesn'?t) mind\b|\bdoesn'?t matter\b/;

const STRONG_VERB =
  /\b(?:prefer|prefers|love|loves|favou?rite|always|usually|generally|typically|normally|remember(?: that)?|only watch(?: in)?|only sit|enjoy|hate|hates|dislike|dislikes|never|avoid|can'?t stand|cannot stand|(?:i'?m|i am|really|not) into)\b/;

/** Negated "like" / "watch" / "sit" is a firm dislike ("I don't like horror"). */
const NEGATED_PLAIN_VERB = /\b(?:like|watch|sit)\b/;

const REQUEST_CUE =
  /\b(?:would like|i'?d like|i want|i need|looking for|can i|could i|could you|can you|please|book|get me|give me|find me|show me|reserve|i'?ll take)\b/;

const WEAK_VERB = /\blike\b/;

/** Needs "about / my / that I", so "forget it, book front-row seats" is not a request to delete memory. */
const RETRACT_CUE =
  /\bforget\s+(?:about|that\s+i|my)\b|\bstop remembering\b|\b(?:remove|delete|clear|erase)\b.*\b(?:preferences?|memory|saved)\b/;

const ANSWER_SESSION = /\b(?:no|nope|not always|not permanently|just|only (?:this|for)|this (?:once|time|booking)|for today|today|tonight|for now)\b/;
const ANSWER_PERMANENT = /\b(?:yes|yeah|yep|sure|always|permanent(?:ly)?|remember|every time|for good|from now on)\b/;

/**
 * How a user answered "remember it for good, or only for this booking?". `null` when the reply is about something else.
 * "Only this time" wins over a polite "yes".
 */
export const parsePreferenceAnswer = (text: string): PreferenceScope | null => {
  const lower = typeof text === 'string' ? text.toLowerCase() : '';
  if (ANSWER_SESSION.test(lower)) return 'session';
  return ANSWER_PERMANENT.test(lower) ? 'permanent' : null;
};

const MAX_EVIDENCE_CHARS = 120;

interface Mention {
  key: PreferenceKey;
  value: string;
  index: number;
}

const findMentions = (clause: string): Mention[] => {
  const mentions: Mention[] = [];
  for (const rule of MENTION_RULES) {
    for (const match of clause.matchAll(rule.pattern)) {
      const raw = match[1];
      if (raw === undefined) continue;
      mentions.push({ key: rule.key, value: rule.toValue(raw), index: match.index ?? 0 });
    }
  }
  return mentions.sort((a, b) => a.index - b.index);
};

export const parsePreferenceSignals = (text: string): ParsedPreferences => {
  const result: ParsedPreferences = { signals: [], ambiguous: [], retractions: [], forOther: false };
  if (typeof text !== 'string' || text.trim() === '') return result;
  result.forOther = FOR_OTHER.test(text.toLowerCase());

  const seen = new Set<string>();

  for (const rawClause of text.toLowerCase().split(CLAUSE_SPLIT)) {
    const clause = rawClause?.trim();
    if (!clause || INDIFFERENCE.test(clause)) continue;

    const mentions = findMentions(clause);
    if (mentions.length === 0) continue;

    if (RETRACT_CUE.test(clause)) {
      for (const { key, value } of mentions) {
        if (!result.retractions.some((r) => r.key === key && r.value === value)) result.retractions.push({ key, value });
      }
      continue;
    }

    const temporary = TEMPORARY_CUE.test(clause);
    const strong = STRONG_VERB.test(clause);
    const request = REQUEST_CUE.test(clause);
    const evidence = clause.slice(0, MAX_EVIDENCE_CHARS);

    for (const mention of mentions) {
      const negative = NEGATION.test(clause.slice(0, mention.index));
      const polarity: PreferencePolarity = negative ? 'negative' : 'positive';
      const firm = strong || (negative && NEGATED_PLAIN_VERB.test(clause));

      let scope: PreferenceScope | null = null;
      if (temporary) scope = 'session';
      else if (request && !firm) scope = 'session';
      else if (firm) scope = 'permanent';
      else if (!negative && WEAK_VERB.test(clause)) {
        result.ambiguous.push({ key: mention.key, value: mention.value, polarity, reason: 'weak_verb', evidence });
        continue;
      }
      if (scope === null) continue;

      const dedupeKey = `${mention.key}|${mention.value}|${polarity}|${scope}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      result.signals.push({ key: mention.key, value: mention.value, polarity, scope, confidence: 1, evidence });
    }
  }

  return result;
};
