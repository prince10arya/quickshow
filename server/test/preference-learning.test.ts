import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { recoverConnection, seedConversation, seedMovie, seedUser } from './helpers/chat-fixtures.js';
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
  ...(await import('../src/modules/memory/preference-learning.service.js')),
  config: (await import('../src/modules/memory/preference-learning.config.js')).DEFAULT_LEARNING_CONFIG,
  prefs: (await import('../src/modules/memory/user-preference.repository.js')).userPreferenceRepository,
  events: (await import('../src/modules/memory/preference-event.repository.js')).preferenceEventRepository,
  recs: (await import('../src/modules/memory/recommendation-event.repository.js')).recommendationEventRepository,
  sessions: (await import('../src/modules/booking-sessions/booking-session.service.js')).bookingSessionService,
  PreferenceService: (await import('../src/modules/memory/preference.service.js')).PreferenceService,
  db: (await import('../src/config/db.js')).db,
  sql: (await import('drizzle-orm')).sql,
});

let counter = 0;
/** 14:00 UTC is 19:30 in the cinema's zone: an evening show. */
const makeShow = async (movieId: string, utcHour = 14): Promise<string> => {
  counter += 1;
  const { db, sql } = await load();
  const rows = await db.execute<{ id: string }>(
    sql`INSERT INTO shows (movie_id, starts_at, price) VALUES (${movieId}, ((now()::date + ${counter}::int) + ${`${utcHour}:00`}::time) AT TIME ZONE 'UTC', 250) RETURNING id`
  );
  return (rows.rows[0] as { id: string }).id;
};

const makeBooking = async (
  userId: string,
  showId: string,
  { seats = ['H4', 'H5'], status = 'CONFIRMED', ageDays = 0 }: { seats?: string[]; status?: string; ageDays?: number } = {}
): Promise<string> => {
  const { db, sql } = await load();
  const rows = await db.execute<{ id: string }>(sql`
    INSERT INTO bookings (user_id, show_id, seat_ids, amount, status, updated_at)
    VALUES (${userId}::uuid, ${showId}::uuid, ${sql.raw(`ARRAY[${seats.map((s) => `'${s}'`).join(',')}]::text[]`)}, 500, ${status}::booking_status,
            now() - ${`${ageDays} days`}::interval)
    RETURNING id`);
  return (rows.rows[0] as { id: string }).id;
};

const setup = async (genres: [number, string][] = [[878, 'Science Fiction']]) => {
  const ctx = await load();
  const userId = await seedUser();
  const movieId = await seedMovie();
  for (const [id, name] of genres) {
    await ctx.db.execute(ctx.sql`INSERT INTO genres (id, name) VALUES (${id}, ${name}) ON CONFLICT DO NOTHING`);
    await ctx.db.execute(ctx.sql`INSERT INTO movie_genres (movie_id, genre_id) VALUES (${movieId}, ${id}) ON CONFLICT DO NOTHING`);
  }
  const lenient = { ...ctx.config, confidenceThresholds: { ...ctx.config.confidenceThresholds, activate: 0.75 } };
  const learner = new ctx.PreferenceLearningService({ config: async () => lenient });
  const book = async (opts: Parameters<typeof makeBooking>[2] = {}, utcHour = 14) => makeBooking(userId, await makeShow(movieId, utcHour), opts);
  return { ...ctx, userId, movieId, learner, book, lenient };
};

const rows = async (ctx: Awaited<ReturnType<typeof setup>>, includeAll = true) =>
  (await ctx.prefs.getUserPreferences(ctx.userId, { includeAll })).map((p) => `${p.key}=${String(p.value)}:${p.status}`).sort();

describe('learnFromBooking', () => {
  it('turns a confirmed booking into candidate preferences, not applied ones', async () => {
    const ctx = await setup();
    const result = await ctx.learner.learnFromBooking(await ctx.book());
    assert.equal(result.recorded, 3);
    assert.deepEqual(await rows(ctx), ['preferred_genre=sci-fi:inactive', 'preferred_seat_position=back:inactive', 'preferred_time=evening:inactive']);
    assert.deepEqual(await rows(ctx, false), []);
  });

  it('applies a preference only after enough independent bookings, never after one', async () => {
    const ctx = await setup();
    for (let i = 0; i < 2; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    assert.deepEqual(await rows(ctx, false), []);
    await ctx.learner.learnFromBooking(await ctx.book());
    assert.deepEqual(await rows(ctx, false), ['preferred_genre=sci-fi:active', 'preferred_seat_position=back:active', 'preferred_time=evening:active']);
    const seat = (await ctx.prefs.getPreference(ctx.userId, 'preferred_seat_position'))!;
    assert.equal(seat.source, 'inferred');
    assert.equal(seat.independentCount, 3);
    assert.ok(seat.confidence >= 0.75 && seat.positiveEvidence > 2.3);
  });

  it('learning the same booking twice adds nothing', async () => {
    const ctx = await setup();
    const booking = await ctx.book();
    assert.equal((await ctx.learner.learnFromBooking(booking)).recorded, 3);
    assert.equal((await ctx.learner.learnFromBooking(booking)).recorded, 0);
    assert.equal((await ctx.events.listByUser(ctx.userId)).length, 3);
  });

  it('learns nothing from a booking that failed, expired or is missing', async () => {
    const ctx = await setup();
    for (const status of ['FAILED', 'CANCELLED', 'REFUNDED', 'PENDING']) {
      assert.equal((await ctx.learner.learnFromBooking(await ctx.book({ status }))).skipped, 'booking_not_confirmed');
    }
    assert.equal((await ctx.learner.learnFromBooking('11111111-1111-4111-8111-111111111111')).skipped, 'booking_not_found');
    assert.deepEqual(await ctx.events.listByUser(ctx.userId), []);
  });

  it('a booking for someone else leaves evidence with no weight, so nothing is learned', async () => {
    const ctx = await setup();
    const conversationId = await seedConversation(ctx.userId);
    const session = await ctx.sessions.getOrCreateSession(ctx.userId, conversationId);
    const show = await makeShow(ctx.movieId);
    await ctx.sessions.updateSession(session.id, { showId: show, slots: { bookingForOther: true } });

    for (let i = 0; i < 4; i += 1) {
      const result = await ctx.learner.learnFromBooking(await makeBooking(ctx.userId, show));
      assert.equal(result.recorded, 3);
    }
    const events = await ctx.events.listByUser(ctx.userId);
    assert.ok(events.every((e) => e.evidenceSource === 'booking_for_other' && e.baseWeight === 0));
    assert.deepEqual(await rows(ctx, false), []);
  });

  it('seats taken straight from the suggestion carry little weight, and the suggestion is marked accepted', async () => {
    const ctx = await setup();
    const show = await makeShow(ctx.movieId);
    const rec = await ctx.recs.record({
      userId: ctx.userId,
      kind: 'seat',
      recommendedOptions: [['H4', 'H5']],
      displayedAlternatives: [['H4', 'H5']],
      context: { showId: show },
    });
    await ctx.learner.learnFromBooking(await makeBooking(ctx.userId, show));

    const seat = (await ctx.events.listByUser(ctx.userId, { key: 'preferred_seat_position' }))[0];
    assert.deepEqual([seat?.evidenceSource, seat?.baseWeight, seat?.recommendationId], ['recommendation_accepted', 0.2, rec.id]);
    const resolved = await ctx.recs.findById(rec.id, ctx.userId);
    assert.deepEqual([resolved?.outcome, resolved?.selectionOrigin], ['accepted', 'agent_recommendation']);
  });

  it('seats changed from the suggestion are a modification with higher weight', async () => {
    const ctx = await setup();
    const show = await makeShow(ctx.movieId);
    await ctx.recs.record({ userId: ctx.userId, kind: 'seat', recommendedOptions: [['C4', 'C5']], context: { showId: show } });
    await ctx.learner.learnFromBooking(await makeBooking(ctx.userId, show));
    const seat = (await ctx.events.listByUser(ctx.userId, { key: 'preferred_seat_position' }))[0];
    assert.deepEqual([seat?.evidenceSource, seat?.baseWeight], ['recommendation_modified', 0.7]);
  });

  it('accepting the agent every time never applies a seat preference', async () => {
    const ctx = await setup();
    for (let i = 0; i < 12; i += 1) {
      const show = await makeShow(ctx.movieId);
      await ctx.recs.record({ userId: ctx.userId, kind: 'seat', recommendedOptions: [['H4', 'H5']], context: { showId: show } });
      await ctx.learner.learnFromBooking(await makeBooking(ctx.userId, show));
    }
    const applied = await rows(ctx, false);
    assert.ok(!applied.some((r) => r.startsWith('preferred_seat_position')), applied.join());
    assert.ok(applied.includes('preferred_time=evening:active')); // the user's own show choice still counts
  });
});

describe('recalculate: guards', () => {
  it('an explicit preference for another value stops the inferred one from applying', async () => {
    const ctx = await setup();
    await ctx.prefs.upsertPreference({ userId: ctx.userId, key: 'preferred_seat_position', value: 'front' });
    for (let i = 0; i < 5; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    const seats = (await ctx.prefs.getUserPreferences(ctx.userId, { includeAll: true })).filter((p) => p.key === 'preferred_seat_position');
    assert.deepEqual(seats.map((p) => [p.value, p.source, p.status]).sort(), [['back', 'inferred', 'candidate'], ['front', 'explicit', 'active']]);
  });

  it('an explicit preference is never overwritten by learning', async () => {
    const ctx = await setup();
    await ctx.prefs.upsertPreference({ userId: ctx.userId, key: 'preferred_seat_position', value: 'back' });
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    const seat = (await ctx.prefs.getPreference(ctx.userId, 'preferred_seat_position'))!;
    assert.deepEqual([seat.source, seat.confidence, seat.independentCount], ['explicit', 1, 0]);
  });

  it('a single-valued key applies only its most confident value', async () => {
    const ctx = await setup();
    for (let i = 0; i < 5; i += 1) await ctx.learner.learnFromBooking(await ctx.book({ seats: ['H4', 'H5'] }));
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book({ seats: ['A4', 'A5'] }));
    const seats = (await rows(ctx, false)).filter((r) => r.startsWith('preferred_seat_position'));
    assert.deepEqual(seats, ['preferred_seat_position=back:active']);
    assert.ok((await rows(ctx)).includes('preferred_seat_position=front:candidate'));
  });

  it('several genres can all apply', async () => {
    const ctx = await setup([[878, 'Science Fiction'], [28, 'Action']]);
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    const genres = (await rows(ctx, false)).filter((r) => r.startsWith('preferred_genre'));
    assert.deepEqual(genres, ['preferred_genre=action:active', 'preferred_genre=sci-fi:active']);
  });
});

describe('recalculate: time and removal', () => {
  it('old evidence fades: the same history applies today and not a year later', async () => {
    const ctx = await setup();
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book({ ageDays: 10 + i }));
    assert.ok((await rows(ctx, false)).includes('preferred_time=evening:active'));

    const later = new ctx.PreferenceLearningService({ config: async () => ctx.lenient, now: () => new Date(Date.now() + 400 * 86_400_000) });
    await later.recalculate(ctx.userId);
    assert.deepEqual(await rows(ctx, false), []);
    assert.ok((await rows(ctx)).includes('preferred_time=evening:inactive'));
  });

  it('a nightly run applies decay to everyone without a new booking', async () => {
    const ctx = await setup();
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book({ ageDays: 20 + i }));
    const later = new ctx.PreferenceLearningService({ config: async () => ctx.lenient, now: () => new Date(Date.now() + 400 * 86_400_000) });
    assert.deepEqual(await later.recalculateAll(), { users: 1, failed: 0 });
    assert.deepEqual(await rows(ctx, false), []);
  });

  it('a removed preference stays removed until the user shows it again', async () => {
    const ctx = await setup();
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book({ ageDays: 30 - i }));
    const seat = (await ctx.prefs.getPreference(ctx.userId, 'preferred_seat_position'))!;
    const remover = new ctx.PreferenceService();
    await remover.remove(ctx.userId, seat._id);

    await ctx.learner.recalculate(ctx.userId);
    await ctx.learner.recalculate(ctx.userId);
    assert.ok(!(await rows(ctx)).some((r) => r.startsWith('preferred_seat_position')), 'restored from old evidence');
    assert.ok((await rows(ctx, false)).includes('preferred_time=evening:active'), 'other preferences are untouched');

    // New behaviour after the removal counts again, from scratch.
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    assert.ok((await rows(ctx, false)).includes('preferred_seat_position=back:active'));
  });

  it('a row the user rejected is not revived', async () => {
    const ctx = await setup();
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    await ctx.db.execute(ctx.sql`UPDATE user_preferences SET status = 'rejected' WHERE key = 'preferred_time'`);
    await ctx.learner.recalculate(ctx.userId);
    assert.ok((await rows(ctx)).includes('preferred_time=evening:rejected'));
  });

  it('concurrent recalculations agree and keep one row per value', async () => {
    const ctx = await setup();
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    await Promise.all([ctx.learner.recalculate(ctx.userId), ctx.learner.recalculate(ctx.userId), ctx.learner.recalculate(ctx.userId)]);
    assert.equal((await rows(ctx)).length, 3);
    assert.equal((await rows(ctx, false)).length, 3);
  });

  it('never mixes users', async () => {
    const ctx = await setup();
    const other = await seedUser('Other');
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book());
    assert.deepEqual(await ctx.prefs.getUserPreferences(other, { includeAll: true }), []);
    assert.deepEqual(await ctx.events.listByUser(other), []);
  });
});

describe('recordGenreSearch', () => {
  it('is weak evidence: one event per conversation, genre and day, never an applied preference', async () => {
    const ctx = await setup();
    const conversationId = await seedConversation(ctx.userId);
    assert.equal(await ctx.learner.recordGenreSearch(ctx.userId, conversationId, 'Science Fiction'), true);
    assert.equal(await ctx.learner.recordGenreSearch(ctx.userId, conversationId, 'Science Fiction'), false);
    assert.equal(await ctx.learner.recordGenreSearch(ctx.userId, conversationId, 'not a genre!'), false);

    const [event] = await ctx.events.listByUser(ctx.userId);
    assert.deepEqual([event?.value, event?.evidenceSource, event?.baseWeight, event?.eventType], ['sci-fi', 'search_behavior', 0.1, 'search_activity']);
    for (let i = 0; i < 20; i += 1) await ctx.learner.recordGenreSearch(ctx.userId, await seedConversation(ctx.userId), 'Science Fiction');
    await ctx.learner.recalculate(ctx.userId);
    assert.deepEqual(await rows(ctx, false), []); // searching alone never applies a preference
  });
});

describe('expireStale', () => {
  it('closes only old unanswered recommendations as ignored', async () => {
    const ctx = await setup();
    const base = { userId: ctx.userId, kind: 'seat' as const, recommendedOptions: [['A1']] };
    const old = await ctx.recs.record(base);
    const fresh = await ctx.recs.record(base);
    const answered = await ctx.recs.record(base);
    await ctx.recs.resolve(answered.id, ctx.userId, { selectedOption: ['A1'], selectionOrigin: 'user', outcome: 'accepted' });
    await ctx.db.execute(ctx.sql`UPDATE recommendation_events SET created_at = now() - interval '10 days' WHERE id IN (${old.id}::uuid, ${answered.id}::uuid)`);

    assert.equal(await ctx.recs.expireStale(7), 1);
    assert.equal((await ctx.recs.findById(old.id, ctx.userId))?.outcome, 'ignored');
    assert.equal((await ctx.recs.findById(fresh.id, ctx.userId))?.outcome, 'pending');
    assert.equal((await ctx.recs.findById(answered.id, ctx.userId))?.outcome, 'accepted');
    assert.equal(await ctx.recs.expireStale(7), 0);
    assert.equal(await ctx.recs.expireStale(0), 0);
  });
});

describe('privacy controls', () => {
  const privacy = async (ctx: Awaited<ReturnType<typeof setup>>) => {
    const { LearningPrivacyService } = await import('../src/modules/memory/learning-privacy.service.js');
    return new LearningPrivacyService(ctx.learner);
  };
  const learnFour = async (ctx: Awaited<ReturnType<typeof setup>>) => {
    for (let i = 0; i < 4; i += 1) await ctx.learner.learnFromBooking(await ctx.book({ ageDays: 5 }));
  };

  it('switching learning off stops what is applied and what is recorded, and switching on brings it back', async () => {
    const ctx = await setup();
    const service = await privacy(ctx);
    await learnFour(ctx);
    assert.equal((await rows(ctx, false)).length, 3);

    assert.deepEqual(await service.setImplicitLearning(ctx.userId, false), { implicitLearning: false, evidenceClearedAt: null });
    assert.deepEqual(await rows(ctx, false), []);

    const before = (await ctx.events.listByUser(ctx.userId)).length;
    assert.equal((await ctx.learner.learnFromBooking(await ctx.book())).skipped, 'implicit_learning_disabled');
    assert.equal(await ctx.learner.recordGenreSearch(ctx.userId, await seedConversation(ctx.userId), 'Science Fiction'), false);
    assert.equal((await ctx.events.listByUser(ctx.userId)).length, before);

    await service.setImplicitLearning(ctx.userId, true);
    assert.equal((await rows(ctx, false)).length, 3);
  });

  it('an explicit preference keeps working while learning is off', async () => {
    const ctx = await setup();
    const service = await privacy(ctx);
    await ctx.prefs.upsertPreference({ userId: ctx.userId, key: 'preferred_format', value: 'IMAX' });
    await service.setImplicitLearning(ctx.userId, false);
    assert.deepEqual(await rows(ctx, false), ['preferred_format=IMAX:active']);
  });

  it('reset removes what was inferred and its evidence but keeps what the user said', async () => {
    const ctx = await setup();
    const service = await privacy(ctx);
    await ctx.prefs.upsertPreference({ userId: ctx.userId, key: 'preferred_format', value: 'IMAX' });
    await ctx.events.record({ userId: ctx.userId, eventType: 'preference_stated', key: 'preferred_format', value: 'IMAX', evidenceSource: 'explicit_permanent', scope: 'permanent', baseWeight: 1, idempotencyKey: 'said-1' });
    await learnFour(ctx);

    const result = await service.resetInferred(ctx.userId);
    assert.deepEqual(result, { preferencesRemoved: 3, eventsRemoved: 12, recommendationsRemoved: 0 });
    assert.deepEqual(await rows(ctx), ['preferred_format=IMAX:active']);
    assert.deepEqual((await ctx.events.listByUser(ctx.userId)).map((e) => e.eventType), ['preference_stated']);
  });

  it('after a reset, earlier bookings are never learned from again, later ones are', async () => {
    const ctx = await setup();
    const service = await privacy(ctx);
    const old = await ctx.book({ ageDays: 3 });
    await ctx.learner.learnFromBooking(old);
    await service.resetInferred(ctx.userId);

    assert.equal((await ctx.learner.learnFromBooking(old)).skipped, 'before_history_cleared');
    assert.deepEqual(await ctx.events.listByUser(ctx.userId), []);
    assert.deepEqual(await ctx.learner.reconcile(7), { checked: 1, learned: 0, failed: 0 });
    assert.deepEqual(await ctx.events.listByUser(ctx.userId), []);

    const fresh = await ctx.book({ ageDays: -1 }); // confirmed after the reset
    assert.equal((await ctx.learner.learnFromBooking(fresh)).recorded, 3);
  });

  it('delete history also erases recommendation records, and only for that user', async () => {
    const ctx = await setup();
    const service = await privacy(ctx);
    const other = await seedUser('Other');
    await ctx.recs.record({ userId: ctx.userId, kind: 'seat', recommendedOptions: [['A1']] });
    const theirs = await ctx.recs.record({ userId: other, kind: 'seat', recommendedOptions: [['A1']] });
    await learnFour(ctx);

    const result = await service.deleteHistory(ctx.userId);
    assert.equal(result.recommendationsRemoved, 1);
    assert.deepEqual(await ctx.events.listByUser(ctx.userId), []);
    assert.ok(await ctx.recs.findById(theirs.id, other));
  });
});

describe('reconcile', () => {
  it('learns from confirmed bookings whose live learning was lost, once', async () => {
    const ctx = await setup();
    const lost = await ctx.book();
    await ctx.book({ status: 'FAILED' });
    await ctx.book({ ageDays: 30 }); // too old to look at
    const learned = await ctx.book();
    await ctx.learner.learnFromBooking(learned);

    assert.deepEqual(await ctx.learner.reconcile(3), { checked: 1, learned: 1, failed: 0 });
    assert.equal((await ctx.events.listByUser(ctx.userId)).filter((e) => e.bookingId === lost).length, 3);
    assert.deepEqual(await ctx.learner.reconcile(3), { checked: 0, learned: 0, failed: 0 });
  });
});
