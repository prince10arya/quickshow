import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { recoverConnection, seedUser } from './helpers/chat-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(async () => {
  await recoverConnection();
  await testDb.reset();
});
after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const load = async () => ({
  events: await import('../src/modules/memory/preference-event.repository.js'),
  recs: (await import('../src/modules/memory/recommendation-event.repository.js')).recommendationEventRepository,
  config: await import('../src/modules/memory/preference-learning.config.js'),
  sql: (await import('drizzle-orm')).sql,
  db: (await import('../src/config/db.js')).db,
});

const isBadRequest = (error: { statusCode?: number }) => error.statusCode === 400;

const sample = (userId: string, overrides: Record<string, unknown> = {}) => ({
  userId,
  eventType: 'preference_stated' as const,
  key: 'preferred_seat_position',
  value: 'back',
  evidenceSource: 'explicit_permanent' as const,
  scope: 'permanent' as const,
  idempotencyKey: 'k1',
  ...overrides,
});

describe('preferenceEventRepository.record', () => {
  it('stores the event with defaults and round-trips jsonb', async () => {
    const { events } = await load();
    const userId = await seedUser();
    const { event, created } = await events.preferenceEventRepository.record(
      sample(userId, { context: { clause: 'x', nested: { n: 1 } }, value: { row: 'J' } })
    );
    assert.equal(created, true);
    assert.equal(event.polarity, 'positive');
    assert.equal(event.baseWeight, 1); // built-in weight of explicit_permanent
    assert.deepEqual(event.value, { row: 'J' });
    assert.deepEqual(event.context, { clause: 'x', nested: { n: 1 } });
    assert.equal(event.sessionId, null);
    assert.ok(event.occurredAt instanceof Date);
  });

  it('takes the base weight from the evidence source unless one is given', async () => {
    const { events } = await load();
    const userId = await seedUser();
    const accepted = await events.preferenceEventRepository.record(
      sample(userId, { evidenceSource: 'recommendation_accepted', scope: 'permanent', idempotencyKey: 'a' })
    );
    const temporary = await events.preferenceEventRepository.record(
      sample(userId, { evidenceSource: 'temporary_preference', scope: 'session', idempotencyKey: 'b' })
    );
    const custom = await events.preferenceEventRepository.record(
      sample(userId, { evidenceSource: 'independent_selection', baseWeight: 0.55, idempotencyKey: 'c' })
    );
    assert.ok(Math.abs(accepted.event.baseWeight - 0.2) < 1e-6);
    assert.equal(temporary.event.baseWeight, 0);
    assert.ok(Math.abs(custom.event.baseWeight - 0.55) < 1e-6);
  });

  it('is idempotent per user: a repeated key writes nothing', async () => {
    const { events, db, sql } = await load();
    const userA = await seedUser('A');
    const userB = await seedUser('B');
    const first = await events.preferenceEventRepository.record(sample(userA));
    const again = await events.preferenceEventRepository.record(sample(userA, { value: 'front' }));
    assert.equal(again.created, false);
    assert.equal(again.event.id, first.event.id);
    assert.equal(again.event.value, 'back'); // the stored event, not the retry

    const other = await events.preferenceEventRepository.record(sample(userB));
    assert.equal(other.created, true);

    const count = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int AS n FROM preference_events`);
    assert.equal(count.rows[0]?.n, 2);
  });

  it('builds the same idempotency key from the same facts only', async () => {
    const { events } = await load();
    const a = events.buildIdempotencyKey('msg-1', 'preferred_genre', 'horror', 'negative');
    assert.equal(a, events.buildIdempotencyKey('msg-1', 'preferred_genre', 'horror', 'negative'));
    assert.notEqual(a, events.buildIdempotencyKey('msg-1', 'preferred_genre', 'horror', 'positive'));
    assert.notEqual(events.buildIdempotencyKey('a', 'bc'), events.buildIdempotencyKey('ab', 'c'));
    assert.match(a, /^[0-9a-f]{64}$/);
  });

  it('rejects invalid input and ids that do not exist', async () => {
    const { events } = await load();
    const userId = await seedUser();
    const repo = events.preferenceEventRepository;
    await assert.rejects(() => repo.record(sample(userId, { baseWeight: 1.5 })), isBadRequest);
    await assert.rejects(() => repo.record(sample(userId, { key: '' })), isBadRequest);
    await assert.rejects(() => repo.record(sample(userId, { idempotencyKey: '' })), isBadRequest);
    await assert.rejects(() => repo.record(sample(userId, { evidenceSource: 'made_up' })), isBadRequest);
    await assert.rejects(() => repo.record(sample('not-a-uuid')), isBadRequest);
    await assert.rejects(() => repo.record(sample(userId, { sessionId: 'nope' })), isBadRequest);

    await assert.rejects(
      () => repo.record(sample(userId, { sessionId: '11111111-1111-4111-8111-111111111111' })),
      isBadRequest
    );
    await recoverConnection();
  });

  it('enforces the weight range in the database as well', async () => {
    const { db, sql } = await load();
    const userId = await seedUser();
    await assert.rejects(
      () =>
        db.execute(sql`
          INSERT INTO preference_events (user_id, event_type, key, value, evidence_source, scope, base_weight, idempotency_key)
          VALUES (${userId}::uuid, 'preference_stated', 'k', '1', 'explicit_permanent', 'permanent', 2, 'x')`),
      (error: Error & { cause?: unknown }) => /preference_events_weight_range/.test(String(error.cause ?? error.message))
    );
  });
});

describe('preferenceEventRepository.listByUser', () => {
  it('lists newest first, filters by key and never crosses users', async () => {
    const { events } = await load();
    const repo = events.preferenceEventRepository;
    const userA = await seedUser('A');
    const userB = await seedUser('B');
    await repo.record(sample(userA, { idempotencyKey: '1', occurredAt: new Date('2026-01-01T00:00:00Z') }));
    await repo.record(sample(userA, { idempotencyKey: '2', key: 'preferred_genre', value: 'horror', occurredAt: new Date('2026-03-01T00:00:00Z') }));
    await repo.record(sample(userA, { idempotencyKey: '3', occurredAt: new Date('2026-02-01T00:00:00Z') }));
    await repo.record(sample(userB, { idempotencyKey: '1' }));

    assert.deepEqual((await repo.listByUser(userA)).map((e) => e.idempotencyKey), ['2', '3', '1']);
    assert.deepEqual(
      (await repo.listByUser(userA, { key: 'preferred_seat_position' })).map((e) => e.idempotencyKey),
      ['3', '1']
    );
    assert.equal((await repo.listByUser(userA, { limit: 1 })).length, 1);
    assert.equal((await repo.listByUser(userB)).length, 1);
    assert.deepEqual(await repo.listByUser('not-a-uuid'), []);
  });
});

describe('recommendationEventRepository', () => {
  const seats = { kind: 'seat' as const, recommendedOptions: [['G4', 'G5']], displayedAlternatives: [['G4', 'G5'], ['G6', 'G7']] };

  it('logs a recommendation as pending, keeping the display order and a caller-minted id', async () => {
    const { recs } = await load();
    const userId = await seedUser();
    const id = '22222222-2222-4222-8222-222222222222';
    const rec = await recs.record({
      ...seats,
      id,
      userId,
      availableAlternatives: ['A1', 'A2', 'G4'],
      context: { showId: 's1', ticketCount: 2 },
    });
    assert.equal(rec.id, id);
    assert.equal(rec.outcome, 'pending');
    assert.equal(rec.policyVersion, 'v1');
    assert.equal(rec.selectedOption, null);
    assert.equal(rec.selectionOrigin, null);
    assert.equal(rec.resolvedAt, null);
    assert.deepEqual(rec.displayedAlternatives, [['G4', 'G5'], ['G6', 'G7']]);
    assert.deepEqual(rec.availableAlternatives, ['A1', 'A2', 'G4']);
    assert.deepEqual(rec.context, { showId: 's1', ticketCount: 2 });
  });

  it('generates an id when none is given and rejects bad input', async () => {
    const { recs } = await load();
    const userId = await seedUser();
    const rec = await recs.record({ ...seats, userId });
    assert.match(rec.id, /^[0-9a-f-]{36}$/);
    await assert.rejects(() => recs.record({ ...seats, userId: 'x' }), isBadRequest);
    await assert.rejects(() => recs.record({ ...seats, userId, kind: 'bogus' as 'seat' }), isBadRequest);
    await assert.rejects(() => recs.record({ ...seats, userId, id: 'not-a-uuid' }), isBadRequest);
  });

  it('resolves once: a repeated resolution returns the first one unchanged', async () => {
    const { recs } = await load();
    const userId = await seedUser();
    const rec = await recs.record({ ...seats, userId });

    const first = await recs.resolve(rec.id, userId, {
      selectedOption: ['G6', 'G7'],
      selectionOrigin: 'user',
      outcome: 'modified',
    });
    assert.equal(first?.outcome, 'modified');
    assert.deepEqual(first?.selectedOption, ['G6', 'G7']);
    assert.equal(first?.selectionOrigin, 'user');
    assert.ok(first?.resolvedAt instanceof Date);

    const second = await recs.resolve(rec.id, userId, {
      selectedOption: ['G4', 'G5'],
      selectionOrigin: 'agent_recommendation',
      outcome: 'accepted',
    });
    assert.equal(second?.outcome, 'modified');
    assert.deepEqual(second?.selectedOption, ['G6', 'G7']);
  });

  it('is user scoped', async () => {
    const { recs } = await load();
    const owner = await seedUser('owner');
    const stranger = await seedUser('stranger');
    const rec = await recs.record({ ...seats, userId: owner });

    assert.equal(await recs.findById(rec.id, stranger), null);
    assert.equal(
      await recs.resolve(rec.id, stranger, { selectedOption: null, selectionOrigin: 'user', outcome: 'rejected' }),
      null
    );
    assert.equal((await recs.findById(rec.id, owner))?.outcome, 'pending');
    assert.equal(await recs.findById('not-a-uuid', owner), null);
  });

  it('rejects an invalid resolution', async () => {
    const { recs } = await load();
    const userId = await seedUser();
    const rec = await recs.record({ ...seats, userId });
    await assert.rejects(
      () => recs.resolve(rec.id, userId, { selectedOption: null, selectionOrigin: 'user', outcome: 'pending' as 'accepted' }),
      isBadRequest
    );
  });
});

describe('learning configuration', () => {
  const insertConfig = async (overrides: { thresholds?: unknown; weights?: unknown; active?: boolean } = {}) => {
    const { db, sql, config } = await load();
    await db.execute(sql`
      INSERT INTO preference_learning_config (
        evidence_weights, confidence_thresholds, min_independent_observations, min_effective_weight, half_life_days, is_active
      ) VALUES (
        ${JSON.stringify(overrides.weights ?? config.DEFAULT_EVIDENCE_WEIGHTS)}::jsonb,
        ${JSON.stringify(overrides.thresholds ?? { activate: 0.9, candidate: 0.7, insufficient: 0.5, priorAlpha: 1, priorBeta: 1 })}::jsonb,
        4, 3, 45, ${overrides.active ?? true}
      )`);
  };

  it('falls back to the built-in defaults when no row is active', async () => {
    const { config } = await load();
    const loaded = await config.loadLearningConfig();
    assert.equal(loaded.version, null);
    assert.equal(loaded.halfLifeDays, 90);
    assert.equal(loaded.evidenceWeights.recommendation_accepted, 0.2);
    assert.equal(loaded.evidenceWeights.temporary_preference, 0);
    assert.equal(loaded.evidenceWeights.booking_for_other, 0);
  });

  it('uses the active row', async () => {
    const { config } = await load();
    await insertConfig({ active: false });
    assert.equal((await config.loadLearningConfig()).version, null);

    await insertConfig({ active: true });
    const loaded = await config.loadLearningConfig();
    assert.equal(typeof loaded.version, 'number');
    assert.equal(loaded.halfLifeDays, 45);
    assert.equal(loaded.minIndependentObservations, 4);
    assert.equal(loaded.confidenceThresholds.activate, 0.9);
  });

  it('ignores an invalid active row and uses the defaults', async () => {
    const { config } = await load();
    await insertConfig({ thresholds: { activate: 0.5, candidate: 0.7, insufficient: 0.5, priorAlpha: 1, priorBeta: 1 } });
    assert.equal((await config.loadLearningConfig()).version, null);
  });

  it('allows only one active row', async () => {
    const { db, sql } = await load();
    await insertConfig({ active: true });
    await assert.rejects(
      () => insertConfig({ active: true }),
      (error: Error & { cause?: unknown }) => /single_active_uq/.test(String(error.cause ?? error.message))
    );
    await recoverConnection();
    const count = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int AS n FROM preference_learning_config`);
    assert.equal(count.rows[0]?.n, 1);
  });

  it('never throws when the repository fails', async () => {
    const { config } = await load();
    const loaded = await config.loadLearningConfig({
      getActive: async () => {
        throw new Error('db down');
      },
    });
    assert.equal(loaded.version, null);
  });
});
