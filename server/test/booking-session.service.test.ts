import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { recoverConnection, seedConversation, seedMovie, seedShow, seedUser } from './helpers/chat-fixtures.js';
import { startTestDb, type TestDb } from './helpers/test-db.js';

let testDb: TestDb;
before(async () => {
  testDb = await startTestDb();
});
beforeEach(() => testDb.reset());
after(async () => {
  await testDb.stop();
  (await import('../src/config/db.js')).closeDb();
});

const load = async () => ({
  repo: (await import('../src/modules/booking-sessions/booking-session.repository.js')).bookingSessionRepository,
  svc: await import('../src/modules/booking-sessions/booking-session.service.js'),
});

const conflict = (error: { statusCode?: number }) => error.statusCode === 409;

describe('bookingSessionRepository', () => {
  it('creates a browsing session at version 1 expiring in ~15 minutes with defaults', async () => {
    const { repo } = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    const session = await repo.create({ userId, conversationId });
    assert.equal(session.status, 'browsing');
    assert.equal(session.version, 1);
    assert.equal(session.userId, userId);
    assert.equal(session.theatreId, 'QuickShow Cinema Main');
    assert.equal(session.seatCount, 0);
    assert.deepEqual(session.selectedSeats, []);
    assert.equal(session.movieId, null);
    assert.equal(session.movieTitle, null);
    const ttl = (session.expiresAt?.getTime() ?? 0) - Date.now();
    assert.ok(ttl > 14 * 60 * 1000 && ttl <= 15 * 60 * 1000, `ttl=${ttl}`);
  });

  it('supports guest sessions and rejects bad conversations', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    assert.equal((await repo.create({ conversationId })).userId, null);
    await assert.rejects(() => repo.create({ conversationId: 'bad' }), (e: { statusCode?: number }) => e.statusCode === 400);
    await assert.rejects(
      () => repo.create({ conversationId: '11111111-1111-4111-8111-111111111111' }),
      (e: { statusCode?: number }) => e.statusCode === 404
    );
    await recoverConnection();
  });

  it('joins the movie title and nulls ids that do not reference a real movie/show', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    const movieId = await seedMovie('tt1', 'Interstellar');
    const showId = await seedShow(movieId);
    const session = await repo.create({ conversationId, movieId, showId, selectedSeats: ['A1', 'A2'], seatCount: 2 });
    assert.equal(session.movieId, 'tt1');
    assert.equal(session.movieTitle, 'Interstellar');
    assert.equal(session.showId, showId);
    assert.deepEqual(session.selectedSeats, ['A1', 'A2']);

    const bogus = await repo.create({ conversationId, movieId: 'nope', showId: 'not-a-uuid' });
    assert.equal(bogus.movieId, null);
    assert.equal(bogus.showId, null);
  });

  it('updateWithVersion applies only the given fields and increments the version', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    await seedMovie('tt1', 'Interstellar');
    const session = await repo.create({ conversationId });
    const updated = await repo.updateWithVersion(session.id, 1, {
      movieId: 'tt1',
      status: 'movie_selected',
      selectedSeats: ['B3', 'B"4'],
      seatCount: 2,
    });
    assert.equal(updated.version, 2);
    assert.equal(updated.status, 'movie_selected');
    assert.equal(updated.movieTitle, 'Interstellar');
    assert.deepEqual(updated.selectedSeats, ['B3', 'B"4']);
    assert.equal(updated.seatCount, 2);
    assert.equal(updated.theatreId, 'QuickShow Cinema Main');
    assert.ok(updated.updatedAt.getTime() >= session.updatedAt.getTime());
  });

  it('optimistic lock: a stale version is a 409, an unknown id a 404, and nothing is written on conflict', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    const session = await repo.create({ conversationId });
    await repo.updateWithVersion(session.id, 1, { status: 'movie_selected' });

    await assert.rejects(() => repo.updateWithVersion(session.id, 1, { status: 'show_selected' }), conflict);
    const after = await repo.findById(session.id);
    assert.equal(after?.status, 'movie_selected');
    assert.equal(after?.version, 2);

    await assert.rejects(
      () => repo.updateWithVersion('11111111-1111-4111-8111-111111111111', 1, {}),
      (e: { statusCode?: number }) => e.statusCode === 404
    );
    await assert.rejects(() => repo.updateWithVersion('bad', 1, {}), (e: { statusCode?: number }) => e.statusCode === 404);
  });

  it('concurrent updates with the same expected version: exactly one wins', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    const session = await repo.create({ conversationId });
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) => repo.updateWithVersion(session.id, 1, { seatCount: i + 1 }))
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    for (const r of results) {
      if (r.status === 'rejected') assert.equal((r.reason as { statusCode?: number }).statusCode, 409);
    }
    assert.equal((await repo.findById(session.id))?.version, 2);
  });

  it('findActiveByConversation returns the newest non-terminal session and skips terminal ones', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    assert.equal(await repo.findActiveByConversation(conversationId), null);
    const done = await repo.create({ conversationId, status: 'confirmed' });
    assert.equal(await repo.findActiveByConversation(conversationId), null);
    const active = await repo.create({ conversationId });
    assert.equal((await repo.findActiveByConversation(conversationId))?.id, active.id);
    assert.notEqual(active.id, done.id);
    assert.equal(await repo.findActiveByConversation('bad'), null);
  });

  it('findActiveByConversation expires an overdue session (status expired, version bumped) and returns null', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    const stale = await repo.create({ conversationId, expiresAt: new Date(Date.now() - 1000) });
    assert.equal(await repo.findActiveByConversation(conversationId), null);
    const reloaded = await repo.findById(stale.id);
    assert.equal(reloaded?.status, 'expired');
    assert.equal(reloaded?.version, 2);
  });

  it('expireStale flips every overdue non-terminal session and reports the count', async () => {
    const { repo } = await load();
    const c1 = await seedConversation();
    const c2 = await seedConversation();
    const past = new Date(Date.now() - 60_000);
    await repo.create({ conversationId: c1, expiresAt: past });
    await repo.create({ conversationId: c2, expiresAt: past, status: 'review' });
    await repo.create({ conversationId: c2, expiresAt: past, status: 'confirmed' }); // terminal: untouched
    await repo.create({ conversationId: c2 }); // not due
    await repo.create({ conversationId: c1, expiresAt: null }); // never expires
    assert.equal(await repo.expireStale(), 2);
    assert.equal(await repo.expireStale(), 0);
  });

  it('terminateSession cancels (default) or expires and bumps the version', async () => {
    const { repo } = await load();
    const conversationId = await seedConversation();
    const session = await repo.create({ conversationId });
    const cancelled = await repo.terminateSession(session.id);
    assert.equal(cancelled?.status, 'cancelled');
    assert.equal(cancelled?.version, 2);
    assert.equal((await repo.terminateSession(session.id, 'expired'))?.status, 'expired');
    assert.equal(await repo.terminateSession('11111111-1111-4111-8111-111111111111'), null);
  });
});

describe('BookingSessionService', () => {
  it('getOrCreateSession reuses the active session and creates one when none exists', async () => {
    const { svc } = await load();
    const userId = await seedUser();
    const conversationId = await seedConversation(userId);
    const first = await svc.bookingSessionService.getOrCreateSession(userId, conversationId);
    const second = await svc.bookingSessionService.getOrCreateSession(userId, conversationId);
    assert.equal(first.id, second.id);
    assert.equal(first.status, 'browsing');
    assert.equal(first.userId, userId);

    const guestConv = await seedConversation();
    assert.equal((await svc.bookingSessionService.getOrCreateSession(null, guestConv)).userId, null);
  });

  it('getOrCreateSession starts a fresh session after expiry', async () => {
    const { svc, repo } = await load();
    const conversationId = await seedConversation();
    const old = await repo.create({ conversationId, expiresAt: new Date(Date.now() - 1000) });
    const fresh = await svc.bookingSessionService.getOrCreateSession(null, conversationId);
    assert.notEqual(fresh.id, old.id);
    assert.equal(fresh.status, 'browsing');
  });

  it('updateSession: optimistic concurrency control with a stale version', async () => {
    const { svc } = await load();
    await seedMovie('m1', 'Movie One');
    const conversationId = await seedConversation();
    const session = await svc.bookingSessionService.getOrCreateSession(null, conversationId);
    assert.equal(session.version, 1);

    const updated = await svc.bookingSessionService.updateSession(session.id, { status: 'movie_selected', movieId: 'm1' }, 1);
    assert.equal(updated.version, 2);
    assert.equal(updated.movieTitle, 'Movie One');

    await assert.rejects(
      () => svc.bookingSessionService.updateSession(session.id, { status: 'show_selected' }, 1),
      (error: { statusCode?: number; message?: string }) => conflict(error) && /Optimistic concurrency conflict/.test(error.message ?? '')
    );
  });

  it('updateSession rejects illegal transitions (409) and unknown sessions (404) without writing', async () => {
    const { svc, repo } = await load();
    const conversationId = await seedConversation();
    const session = await svc.bookingSessionService.getOrCreateSession(null, conversationId);
    await assert.rejects(() => svc.bookingSessionService.updateSession(session.id, { status: 'confirmed' }), conflict);
    assert.equal((await repo.findById(session.id))?.version, 1);
    await assert.rejects(
      () => svc.bookingSessionService.updateSession('11111111-1111-4111-8111-111111111111', {}),
      (e: { statusCode?: number }) => e.statusCode === 404
    );
  });

  it('updateSession cascades: changing the movie clears show and seats, changing the show clears seats', async () => {
    const { svc } = await load();
    const m1 = await seedMovie('m1', 'One');
    const m2 = await seedMovie('m2', 'Two');
    const show1 = await seedShow(m1);
    const show2 = await seedShow(m1);
    const conversationId = await seedConversation();
    let session = await svc.bookingSessionService.getOrCreateSession(null, conversationId);
    session = await svc.bookingSessionService.updateSession(session.id, { movieId: m1, status: 'movie_selected' });
    session = await svc.bookingSessionService.updateSession(session.id, { showId: show1, status: 'show_selected' });
    session = await svc.bookingSessionService.updateSession(session.id, { selectedSeats: ['G10', 'G11'], seatCount: 2, status: 'seats_selected' });
    assert.deepEqual(session.selectedSeats, ['G10', 'G11']);

    const reshow = await svc.bookingSessionService.updateSession(session.id, { showId: show2 });
    assert.deepEqual(reshow.selectedSeats, []);
    assert.equal(reshow.seatCount, 0);
    assert.equal(reshow.status, 'show_selected');
    assert.equal(reshow.showId, show2);

    const removie = await svc.bookingSessionService.updateSession(session.id, { movieId: m2 });
    assert.equal(removie.showId, null);
    assert.equal(removie.status, 'movie_selected');
    assert.equal(removie.movieTitle, 'Two');
  });

  it('handleToolResult drives the session deterministically through the booking flow', async () => {
    const { svc } = await load();
    const movieId = await seedMovie('m_interstellar', 'Interstellar');
    const showId = await seedShow(movieId);
    const conversationId = await seedConversation();
    const service = svc.bookingSessionService;
    const session = await service.getOrCreateSession(null, conversationId);

    const s1 = await service.handleToolResult(session, 'get_movie_details', { movie: { id: 'm_interstellar', title: 'Interstellar' } });
    assert.equal(s1?.movieId, 'm_interstellar');
    assert.equal(s1?.movieTitle, 'Interstellar');
    assert.equal(s1?.status, 'movie_selected');

    const s2 = await service.handleToolResult(s1, 'search_upcoming_shows', { showId });
    assert.equal(s2?.showId, showId);
    assert.equal(s2?.status, 'show_selected');

    const s2b = await service.handleToolResult(s2, 'check_show_availability', { showId, success: true });
    assert.equal(s2b?.status, 'availability_checked');

    const s3 = await service.handleToolResult(s2b, 'suggest_contiguous_seats', { seats: ['G10', 'G11'] });
    assert.deepEqual(s3?.selectedSeats, ['G10', 'G11']);
    assert.equal(s3?.seatCount, 2);
    assert.equal(s3?.status, 'seats_selected');

    const s4 = await service.handleToolResult(s3, 'prepare_booking_summary', {
      bookingSummary: { movieTitle: 'Interstellar', seats: ['G10', 'G11'], totalAmount: 500 },
    });
    assert.equal(s4?.status, 'review');
    assert.equal(s4?.version, 6);
  });

  it('handleToolResult supports a single-show search result and the legacy `_id` fields', async () => {
    const { svc } = await load();
    const movieId = await seedMovie('m1', 'One');
    const showId = await seedShow(movieId);
    const conversationId = await seedConversation();
    const service = svc.bookingSessionService;
    const session = await service.getOrCreateSession(null, conversationId);
    const s1 = await service.handleToolResult(session, 'get_movie_details', { title: 'One', _id: 'm1' });
    assert.equal(s1?.movieId, 'm1');
    const s2 = await service.handleToolResult(s1, 'search_upcoming_shows', { shows: [{ _id: showId }] });
    assert.equal(s2?.showId, showId);
    assert.equal(s2?.status, 'show_selected');
  });

  it('handleToolResult leaves the session alone for unknown tools, empty output or nothing to record', async () => {
    const { svc } = await load();
    const conversationId = await seedConversation();
    const service = svc.bookingSessionService;
    const session = await service.getOrCreateSession(null, conversationId);
    assert.equal(await service.handleToolResult(session, 'list_movies', { movies: [] }), session);
    assert.equal(await service.handleToolResult(session, 'get_movie_details', null), session);
    assert.equal(await service.handleToolResult(session, 'search_upcoming_shows', { shows: [{}, {}] }), session);
    assert.equal(await service.handleToolResult(session, 'suggest_contiguous_seats', { seats: [] }), session);
    assert.equal(await service.handleToolResult(null, 'get_movie_details', { title: 'x' }), null);
    assert.equal((await service.getActiveSession(conversationId))?.version, 1);
  });

  it('handleToolResult surfaces an illegal transition as a 409 (caller logs and continues)', async () => {
    const { svc } = await load();
    const conversationId = await seedConversation();
    const service = svc.bookingSessionService;
    const session = await service.getOrCreateSession(null, conversationId);
    await assert.rejects(() => service.handleToolResult(session, 'check_show_availability', { success: true }), conflict);
  });

  it('cancelSession and expireStaleSessions', async () => {
    const { svc, repo } = await load();
    const conversationId = await seedConversation();
    const service = svc.bookingSessionService;
    const session = await service.getOrCreateSession(null, conversationId);
    assert.equal((await service.cancelSession(session.id)).status, 'cancelled');
    await assert.rejects(
      () => service.cancelSession('11111111-1111-4111-8111-111111111111'),
      (e: { statusCode?: number }) => e.statusCode === 404
    );
    await repo.create({ conversationId, expiresAt: new Date(Date.now() - 1000) });
    assert.equal(await service.expireStaleSessions(), 1);
    assert.equal(await svc.expireStaleSessions(), 0);
  });

  it('is injectable with a fake repository (unit isolation)', async () => {
    const { svc } = await load();
    const calls: string[] = [];
    const fake = {
      findActiveByConversation: async () => null,
      findById: async () => null,
      create: async () => {
        calls.push('create');
        return { id: 'x' } as never;
      },
      updateWithVersion: async () => ({}) as never,
      terminateSession: async () => null,
      expireStale: async () => 0,
    };
    const service = new svc.BookingSessionService(fake);
    await service.getOrCreateSession('u', 'c');
    assert.deepEqual(calls, ['create']);
  });
});

describe('sessionUpdatesFromToolResult (pure)', () => {
  it('maps tool outputs and ignores noise', async () => {
    const { svc } = await load();
    const map = svc.sessionUpdatesFromToolResult;
    assert.deepEqual(map('suggest_contiguous_seats', ['A1', 'A2']), { selectedSeats: ['A1', 'A2'], seatCount: 2, status: 'seats_selected' });
    assert.deepEqual(map('check_show_availability', { success: true }), { status: 'availability_checked' });
    assert.deepEqual(map('prepare_booking_summary', { movieId: 5, seats: [1, 2] }), {
      movieId: '5',
      selectedSeats: ['1', '2'],
      seatCount: 2,
      status: 'review',
    });
    assert.equal(map('nope', { a: 1 }), null);
    assert.equal(map('get_movie_details', 'string'), null);
    assert.equal(map('get_movie_details', { movie: {} }), null);
  });
});
