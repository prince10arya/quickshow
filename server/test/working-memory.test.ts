import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { recoverConnection, seedConversation, seedMovie, seedShow, seedUser } from './helpers/chat-fixtures.js';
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
  repo: (await import('../src/modules/booking-sessions/booking-session.repository.js')).bookingSessionRepository,
  svc: (await import('../src/modules/booking-sessions/booking-session.service.js')).bookingSessionService,
  machine: await import('../src/modules/booking-sessions/booking-session.state-machine.js'),
  db: (await import('../src/config/db.js')).db,
  sql: (await import('drizzle-orm')).sql,
});

const isBadRequest = (error: { statusCode?: number }) => error.statusCode === 400;

const pending = {
  action: 'seat_reservation' as const,
  showId: 'show-1',
  seats: ['G4', 'G5'],
  amount: 500,
  requestedAt: '2026-12-16T10:00:00.000Z',
};

const setup = async () => {
  const ctx = await load();
  const userId = await seedUser();
  const conversationId = await seedConversation(userId);
  const session = await ctx.svc.getOrCreateSession(userId, conversationId);
  return { ...ctx, userId, conversationId, session };
};

describe('working memory: slots and pending confirmation', () => {
  it('starts empty', async () => {
    const { session } = await setup();
    assert.deepEqual(session.slots, {});
    assert.deepEqual(session.temporaryPreferences, []);
    assert.equal(session.pendingConfirmation, null);
  });

  it('merges slot updates and clears a slot with null', async () => {
    const { svc, session } = await setup();
    const a = await svc.updateSession(session.id, { slots: { intent: 'booking_action', genre: 'sci-fi' } });
    assert.deepEqual(a.slots, { intent: 'booking_action', genre: 'sci-fi' });

    const b = await svc.updateSession(session.id, { slots: { preferredTime: 'evening', budgetMax: 400 } });
    assert.deepEqual(b.slots, { intent: 'booking_action', genre: 'sci-fi', preferredTime: 'evening', budgetMax: 400 });

    const c = await svc.updateSession(session.id, { slots: { genre: null } });
    assert.deepEqual(c.slots, { intent: 'booking_action', preferredTime: 'evening', budgetMax: 400 });
    assert.equal(c.version, session.version + 3);
  });

  it('rejects malformed slots, temporary preferences and pending confirmations', async () => {
    const { svc, session } = await setup();
    await assert.rejects(() => svc.updateSession(session.id, { slots: { budgetMax: -5 } }), isBadRequest);
    await assert.rejects(() => svc.updateSession(session.id, { slots: { preferredTime: 'noon' as 'evening' } }), isBadRequest);
    await assert.rejects(
      () => svc.updateSession(session.id, { slots: { surprise: 1 } as never }),
      isBadRequest
    );
    await assert.rejects(
      () => svc.updateSession(session.id, { pendingConfirmation: { ...pending, action: 'refund' as 'seat_reservation' } }),
      isBadRequest
    );
    await assert.rejects(
      () => svc.updateSession(session.id, { temporaryPreferences: [{ key: '', value: 'x', polarity: 'positive', recordedAt: 'now' }] }),
      isBadRequest
    );
    // Nothing was written.
    assert.equal((await svc.getActiveSession(session.conversationId))?.version, session.version);
  });

  it('stores and clears a pending confirmation', async () => {
    const { svc, session } = await setup();
    const withPending = await svc.updateSession(session.id, { pendingConfirmation: pending });
    assert.deepEqual(withPending.pendingConfirmation, pending);
    const cleared = await svc.updateSession(session.id, { pendingConfirmation: null });
    assert.equal(cleared.pendingConfirmation, null);
  });

  it('keeps the optimistic lock: a stale version is a 409', async () => {
    const { svc, session } = await setup();
    await svc.updateSession(session.id, { slots: { genre: 'drama' } });
    await assert.rejects(
      () => svc.updateSession(session.id, { slots: { genre: 'comedy' } }, session.version),
      (error: { statusCode?: number }) => error.statusCode === 409
    );
  });
});

describe('working memory: temporary preferences', () => {
  const front = { key: 'preferred_seat_position', value: 'front', polarity: 'positive' } as const;

  it('records them with a timestamp and refreshes a repeated statement instead of duplicating it', async () => {
    const { svc, session } = await setup();
    const first = await svc.recordTemporaryPreferences(session.id, [front]);
    assert.equal(first.temporaryPreferences.length, 1);
    assert.match(first.temporaryPreferences[0]?.recordedAt ?? '', /^\d{4}-\d{2}-\d{2}T/);

    await new Promise((resolve) => setTimeout(resolve, 5));
    const again = await svc.recordTemporaryPreferences(session.id, [front, { key: 'preferred_format', value: '3D', polarity: 'positive' }]);
    assert.deepEqual(
      again.temporaryPreferences.map((p) => [p.key, p.value]),
      [
        ['preferred_seat_position', 'front'],
        ['preferred_format', '3D'],
      ]
    );
    assert.ok((again.temporaryPreferences[0]?.recordedAt ?? '') > (first.temporaryPreferences[0]?.recordedAt ?? ''));
  });

  it('keeps only the newest 20', async () => {
    const { svc, session } = await setup();
    const many = Array.from({ length: 25 }, (_, i) => ({ key: 'preferred_genre', value: `g${i}`, polarity: 'positive' as const }));
    const result = await svc.recordTemporaryPreferences(session.id, many);
    assert.equal(result.temporaryPreferences.length, 20);
    assert.equal(result.temporaryPreferences[0]?.value, 'g5');
    assert.equal(result.temporaryPreferences[19]?.value, 'g24');
  });

  it('is a no-op for an empty list and a 404 for an unknown session', async () => {
    const { svc, session } = await setup();
    assert.equal((await svc.recordTemporaryPreferences(session.id, [])).version, session.version);
    await assert.rejects(
      () => svc.recordTemporaryPreferences('11111111-1111-4111-8111-111111111111', [front]),
      (error: { statusCode?: number }) => error.statusCode === 404
    );
  });

  it('never leaks into another conversation', async () => {
    const { svc, session, userId } = await setup();
    const otherConversation = await seedConversation(userId);
    const other = await svc.getOrCreateSession(userId, otherConversation);
    await svc.recordTemporaryPreferences(session.id, [front]);
    assert.deepEqual((await svc.getActiveSession(otherConversation))?.temporaryPreferences, []);
    assert.equal(other.id !== session.id, true);
  });
});

describe('working memory: cascade invalidation of dependent state', () => {
  const base = { movieId: 'm1', showId: 's1', status: 'seats_selected' as const, selectedSeats: ['G4', 'G5'] };

  it('clears the pending confirmation when the movie, show or seats change', async () => {
    const { machine } = await load();
    const { applyCascadeInvalidations: cascade } = machine;
    assert.equal(cascade(base, { movieId: 'm2' }).pendingConfirmation, null);
    assert.equal(cascade(base, { showId: 's2' }).pendingConfirmation, null);
    assert.equal(cascade(base, { selectedSeats: ['G6', 'G7'] }).pendingConfirmation, null);
  });

  it('keeps it when nothing it depends on changes, or when the caller sets a new one', async () => {
    const { machine } = await load();
    const { applyCascadeInvalidations: cascade } = machine;
    assert.equal('pendingConfirmation' in cascade(base, { slots: { genre: 'drama' } }), false);
    assert.equal('pendingConfirmation' in cascade(base, { selectedSeats: ['G5', 'G4'] }), false); // same seats, any order
    assert.equal('pendingConfirmation' in cascade(base, { movieId: 'm1' }), false);
    assert.deepEqual(cascade(base, { movieId: 'm2', pendingConfirmation: pending }).pendingConfirmation, pending);
  });

  it('leaves slots and temporary preferences alone when the selection changes', async () => {
    const { machine } = await load();
    const result = machine.applyCascadeInvalidations(base, {
      movieId: 'm2',
      slots: { genre: 'drama' },
      temporaryPreferences: [{ key: 'k', value: 'v', polarity: 'positive', recordedAt: 'now' }],
    });
    assert.deepEqual(result.slots, { genre: 'drama' });
    assert.equal(result.temporaryPreferences?.length, 1);
    assert.equal(result.showId, null);
    assert.deepEqual(result.selectedSeats, []);
  });

  it('end to end: choosing another movie wipes show, seats and the pending confirmation but not the wishes', async () => {
    const { svc, session } = await setup();
    const movieA = await seedMovie('tt0000001', 'Alpha');
    const movieB = await seedMovie('tt0000002', 'Beta');
    const showId = await seedShow(movieA);

    await svc.updateSession(session.id, { movieId: movieA, slots: { genre: 'drama' } });
    await svc.recordTemporaryPreferences(session.id, [{ key: 'preferred_seat_position', value: 'front', polarity: 'positive' }]);
    await svc.updateSession(session.id, { showId, selectedSeats: ['G4', 'G5'], seatCount: 2, status: 'show_selected' });
    await svc.updateSession(session.id, { status: 'seats_selected', pendingConfirmation: { ...pending, showId } });

    const switched = await svc.updateSession(session.id, { movieId: movieB });
    assert.equal(switched.showId, null);
    assert.deepEqual(switched.selectedSeats, []);
    assert.equal(switched.pendingConfirmation, null);
    assert.equal(switched.status, 'movie_selected');
    assert.deepEqual(switched.slots, { genre: 'drama' });
    assert.equal(switched.temporaryPreferences.length, 1);
  });
});

describe('working memory: recovery after the session expires', () => {
  const expire = async (conversationId: string, interval = '1 minute') => {
    const { db, sql } = await load();
    await db.execute(
      sql`UPDATE booking_sessions SET expires_at = now() - ${sql.raw(`interval '${interval}'`)} WHERE conversation_id = ${conversationId}::uuid`
    );
  };

  it('carries the user wishes over but not the show, seats or pending confirmation', async () => {
    const { svc, userId, conversationId, session } = await setup();
    const movieId = await seedMovie();
    const showId = await seedShow(movieId);
    await svc.updateSession(session.id, { movieId, slots: { genre: 'sci-fi', budgetMax: 400 } });
    await svc.recordTemporaryPreferences(session.id, [{ key: 'preferred_seat_position', value: 'front', polarity: 'positive' }]);
    await svc.updateSession(session.id, { showId, selectedSeats: ['G4'], seatCount: 1, status: 'show_selected' });
    await svc.updateSession(session.id, { pendingConfirmation: { ...pending, showId } });

    await expire(conversationId);
    const next = await svc.getOrCreateSession(userId, conversationId);

    assert.notEqual(next.id, session.id);
    assert.equal(next.status, 'movie_selected');
    assert.equal(next.movieId, movieId);
    assert.deepEqual(next.slots, { genre: 'sci-fi', budgetMax: 400 });
    assert.deepEqual(next.temporaryPreferences.map((p) => p.value), ['front']);
    assert.equal(next.showId, null);
    assert.deepEqual(next.selectedSeats, []);
    assert.equal(next.pendingConfirmation, null);
    assert.equal(next.version, 1);
  });

  it('does not resurrect a session that expired long ago', async () => {
    const { svc, userId, conversationId, session } = await setup();
    await svc.updateSession(session.id, { slots: { genre: 'drama' } });
    await expire(conversationId, '3 days');
    const next = await svc.getOrCreateSession(userId, conversationId);
    assert.equal(next.status, 'browsing');
    assert.deepEqual(next.slots, {});
  });

  it('does not recover from a cancelled session or another conversation', async () => {
    const { svc, userId, conversationId, session } = await setup();
    await svc.updateSession(session.id, { slots: { genre: 'drama' } });
    await svc.cancelSession(session.id);
    assert.deepEqual((await svc.getOrCreateSession(userId, conversationId)).slots, {});

    const other = await seedConversation(userId);
    assert.deepEqual((await svc.getOrCreateSession(userId, other)).slots, {});
  });

  it('still creates a session when recovery is unavailable or fails', async () => {
    const { userId, repo } = await setup();
    const { BookingSessionService } = await import('../src/modules/booking-sessions/booking-session.service.js');
    const freshConversation = await seedConversation(userId);

    const failing = new BookingSessionService({
      ...repo,
      findLatestExpired: async () => {
        throw new Error('db hiccup');
      },
    });
    assert.equal((await failing.getOrCreateSession(userId, freshConversation)).status, 'browsing');

    const withoutRecovery = new BookingSessionService({ ...repo, findLatestExpired: undefined });
    assert.equal((await withoutRecovery.getOrCreateSession(userId, await seedConversation(userId))).status, 'browsing');
  });
});
