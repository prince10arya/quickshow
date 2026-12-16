/**
 * Shows how fast an inferred preference activates under different thresholds and booking rhythms.
 * Run: npx tsx scripts/simulate-preference-confidence.ts
 * Uses the real scorer, so the numbers match production behaviour for the same config.
 */
import { DEFAULT_LEARNING_CONFIG } from '../src/modules/memory/preference-learning.config.js';
import { decideActivation, scoreEvidence, type ScorableEvent, type ScoringConfig } from '../src/modules/memory/preference-confidence.js';

const DAY_MS = 86_400_000;
const START = Date.UTC(2026, 0, 1);

const config = (activate: number, halfLifeDays = 90): ScoringConfig => ({
  ...DEFAULT_LEARNING_CONFIG,
  halfLifeDays,
  confidenceThresholds: { ...DEFAULT_LEARNING_CONFIG.confidenceThresholds, activate, candidate: Math.min(activate, 0.65) },
});

const event = (n: number, day: number, source: ScorableEvent['evidenceSource'], weight: number): ScorableEvent => ({
  baseWeight: weight,
  polarity: 'positive',
  occurredAt: new Date(START + day * DAY_MS),
  evidenceSource: source,
  sessionId: `session-${n}`,
  bookingId: `booking-${n}`,
  idempotencyKey: `k-${n}`,
});

/** The booking number at which the preference first activates (checked right after each booking), or null. */
const bookingsToActivate = (everyDays: number, cfg: ScoringConfig, source: ScorableEvent['evidenceSource'], weight: number, max = 60) => {
  const events: ScorableEvent[] = [];
  for (let n = 1; n <= max; n += 1) {
    const day = n * everyDays;
    events.push(event(n, day, source, weight));
    const now = new Date(START + day * DAY_MS);
    const decision = decideActivation(scoreEvidence(events, cfg, now), cfg, { explicitConflict: false, validContext: true });
    if (decision.status === 'active') return { bookings: n, days: day };
  }
  return null;
};

const show = (label: string, r: ReturnType<typeof bookingsToActivate>) =>
  `${label.padEnd(34)}${r ? `${String(r.bookings).padStart(3)} bookings, ${String(r.days).padStart(4)} days` : '       never (60 bookings)'}`;

console.log('Independent selections (weight 0.8), same choice every time\n');
for (const everyDays of [7, 14, 30, 60]) {
  console.log(`one booking every ${everyDays} days`);
  for (const activate of [0.85, 0.8, 0.75, 0.7]) console.log('  ' + show(`activate at ${activate}`, bookingsToActivate(everyDays, config(activate), 'independent_selection', 0.8)));
}

console.log('\nAccepting the agent suggestion every time (weight 0.2), one booking every 7 days');
for (const activate of [0.85, 0.7, 0.65]) console.log('  ' + show(`activate at ${activate}`, bookingsToActivate(7, config(activate), 'recommendation_accepted', 0.2)));

console.log('\nLongest-run ceiling: confidence after infinite bookings at one rhythm (activate 0.85, half-life 90 days)');
for (const everyDays of [7, 14, 30, 60, 120]) {
  const ratio = 0.5 ** (everyDays / 90);
  const positive = 0.8 / (1 - ratio);
  console.log(`  every ${String(everyDays).padStart(3)} days: ${((1 + positive) / (2 + positive)).toFixed(3)}`);
}
