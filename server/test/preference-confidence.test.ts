import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@127.0.0.1:1/unused';
const { decayFactor, scoreEvidence, decideActivation } = await import('../src/modules/memory/preference-confidence.js');
const { DEFAULT_LEARNING_CONFIG } = await import('../src/modules/memory/preference-learning.config.js');

type Source = 'independent_selection' | 'recommendation_accepted' | 'recommendation_modified' | 'search_behavior' | 'explicit_rejection';
const NOW = new Date(Date.UTC(2026, 5, 1));
const DAY = 86_400_000;
let n = 0;
const ev = (o: { source?: Source; weight?: number; ageDays?: number; polarity?: 'positive' | 'negative'; session?: string | null; booking?: string | null } = {}) => {
  n += 1;
  return {
    baseWeight: o.weight ?? 0.8,
    polarity: o.polarity ?? 'positive',
    occurredAt: new Date(NOW.getTime() - (o.ageDays ?? 0) * DAY),
    evidenceSource: o.source ?? 'independent_selection',
    sessionId: o.session === undefined ? `s${n}` : o.session,
    bookingId: o.booking === undefined ? `b${n}` : o.booking,
    idempotencyKey: `k${n}`,
  };
};
const cfg = DEFAULT_LEARNING_CONFIG;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} !~ ${b}`);

describe('decayFactor', () => {
  it('halves every half-life and never grows for future-dated events', () => {
    near(decayFactor(0, 90), 1);
    near(decayFactor(90, 90), 0.5);
    near(decayFactor(180, 90), 0.25);
    near(decayFactor(-10, 90), 1);
    near(decayFactor(45, 45), 0.5);
  });
});

describe('scoreEvidence', () => {
  it('starts at the prior and applies (alpha + P) / (alpha + beta + P + N)', () => {
    near(scoreEvidence([], cfg, NOW).confidence, 0.5);
    const score = scoreEvidence([ev(), ev(), ev()], cfg, NOW);
    near(score.positive, 2.4);
    near(score.confidence, 3.4 / 4.4);
    assert.equal(score.independentCount, 3);
  });

  it('weighs negative evidence separately and lowers confidence', () => {
    const score = scoreEvidence([ev(), ev(), ev({ polarity: 'negative', weight: 0.6, source: 'explicit_rejection' })], cfg, NOW);
    near(score.positive, 1.6);
    near(score.negative, 0.6);
    near(score.confidence, 2.6 / 4.2);
  });

  it('decays old evidence', () => {
    const fresh = scoreEvidence([ev()], cfg, NOW);
    const old = scoreEvidence([ev({ ageDays: 90 })], cfg, NOW);
    near(old.positive, 0.4);
    assert.ok(old.confidence < fresh.confidence);
    assert.equal(scoreEvidence([ev({ ageDays: 3650 })], cfg, NOW).positive < 1e-9, true);
  });

  it('counts one decision once per polarity (acceptance and booking are not two observations)', () => {
    const twice = scoreEvidence([ev({ session: 's', booking: 'b', weight: 0.2, source: 'recommendation_accepted' }), ev({ session: 's', booking: 'b' })], cfg, NOW);
    near(twice.positive, 0.8);
    assert.equal(twice.independentCount, 1);
  });

  it('only the user\'s own choices are independent observations', () => {
    const score = scoreEvidence(
      [ev({ source: 'recommendation_accepted', weight: 0.2 }), ev({ source: 'search_behavior', weight: 0.1 }), ev({ source: 'recommendation_modified', weight: 0.7 })],
      cfg,
      NOW
    );
    assert.equal(score.independentCount, 1);
  });

  it('weight 0 evidence (temporary, other person, system) adds nothing', () => {
    const base = scoreEvidence([ev()], cfg, NOW);
    const withZero = scoreEvidence([ev(), ev({ weight: 0 }), ev({ weight: 0, source: 'independent_selection' })], cfg, NOW);
    near(withZero.confidence, base.confidence);
    assert.equal(withZero.independentCount, 1);
  });

  it('is not changed by event order and reports the latest observation', () => {
    const events = [ev({ ageDays: 30 }), ev({ ageDays: 3 }), ev({ ageDays: 60 })];
    near(scoreEvidence(events, cfg, NOW).confidence, scoreEvidence([...events].reverse(), cfg, NOW).confidence);
    assert.equal(scoreEvidence(events, cfg, NOW).lastObservedAt?.getTime(), NOW.getTime() - 3 * DAY);
  });
});

describe('decideActivation', () => {
  const ok = { explicitConflict: false, validContext: true };
  const many = (count: number, weight = 0.8) => Array.from({ length: count }, () => ev({ weight }));

  it('activates only with enough strong, independent, diverse evidence', () => {
    const decision = decideActivation(scoreEvidence(many(9), cfg, NOW), cfg, ok);
    assert.deepEqual([decision.band, decision.status, decision.blockers], ['eligible', 'active', []]);
  });

  it('three independent selections are only a candidate at the default 0.85', () => {
    const decision = decideActivation(scoreEvidence(many(3), cfg, NOW), cfg, ok);
    assert.deepEqual([decision.band, decision.status], ['candidate', 'candidate']);
  });

  it('maps the confidence bands from the plan', () => {
    const at = (confidence: number) => {
      // Build a score directly: only confidence matters for the band.
      const score = { positive: 99, negative: 0, confidence, independentCount: 99, lastObservedAt: null };
      return decideActivation(score, cfg, ok).band;
    };
    assert.deepEqual([at(0.9), at(0.85), at(0.84), at(0.65), at(0.64), at(0.4), at(0.39)], [
      'eligible', 'eligible', 'candidate', 'candidate', 'insufficient', 'insufficient', 'none',
    ]);
  });

  it('holds back an eligible preference and says why', () => {
    const strong = { positive: 9, negative: 0, confidence: 0.9, independentCount: 5, lastObservedAt: null };
    assert.deepEqual(decideActivation({ ...strong, independentCount: 2 }, cfg, ok).blockers, ['too_few_independent_observations']);
    assert.deepEqual(decideActivation({ ...strong, positive: 1.5 }, cfg, ok).blockers, ['too_little_effective_evidence']);
    assert.deepEqual(decideActivation(strong, cfg, { ...ok, explicitConflict: true }).blockers, ['explicit_preference_conflicts']);
    assert.deepEqual(decideActivation(strong, cfg, { ...ok, validContext: false }).blockers, ['invalid_context']);
    assert.equal(decideActivation({ ...strong, independentCount: 2 }, cfg, ok).status, 'candidate');
  });

  it('repeated acceptance of agent suggestions never activates a preference', () => {
    const accepted = Array.from({ length: 200 }, () => ev({ source: 'recommendation_accepted', weight: 0.2 }));
    const score = scoreEvidence(accepted, cfg, NOW);
    assert.equal(score.independentCount, 0);
    assert.notEqual(decideActivation(score, cfg, ok).status, 'active');
    const lenient = { ...cfg, confidenceThresholds: { ...cfg.confidenceThresholds, activate: 0.6, candidate: 0.5 } };
    assert.notEqual(decideActivation(scoreEvidence(accepted, lenient, NOW), lenient, ok).status, 'active');
  });

  it('honours a different configuration (half-life, thresholds, minimums)', () => {
    const quick = { ...cfg, halfLifeDays: 10, confidenceThresholds: { ...cfg.confidenceThresholds, activate: 0.7 }, minIndependentObservations: 2, minEffectiveWeight: 1 };
    assert.equal(decideActivation(scoreEvidence(many(3), quick, NOW), quick, ok).status, 'active');
    near(decayFactor(10, quick.halfLifeDays), 0.5);
  });
});
