import assert from 'node:assert/strict';
import test from 'node:test';
import { SeatHoldStore } from '../src/modules/inventory/seat-hold-store.js';

test('Concurrency: 100 simultaneous users competing for the same seat results in exactly 1 hold and 99 rejections', async () => {
  const seatHoldStore = new SeatHoldStore();
  const showId = 'show_concurrency_101';
  const targetSeat = 'G9';
  const totalUsers = 100;

  const attempts = Array.from({ length: totalUsers }, (_, index) =>
    seatHoldStore.holdSeatsAtomic(showId, [targetSeat], `res_${index + 1}`, `user_${index + 1}`, 300_000)
  );
  const results = await Promise.all(attempts);

  assert.equal(results.filter((r) => r.success).length, 1, 'Exactly one user must win the seat hold');
  assert.equal(results.filter((r) => !r.success).length, 99, 'All other 99 users must be rejected');

  assert.ok(seatHoldStore.getSeatHold(showId, targetSeat), 'Active hold must exist in the store');
  assert.equal(seatHoldStore.isSeatHeld(showId, targetSeat), true);
});

test('Concurrency: Multi-seat all-or-nothing rollback prevents partial holds', async () => {
  const seatHoldStore = new SeatHoldStore();
  const showId = 'show_concurrency_102';

  const user1 = await seatHoldStore.holdSeatsAtomic(showId, ['G3'], 'res_u1', 'user_1', 300_000);
  assert.equal(user1.success, true);

  const user2 = await seatHoldStore.holdSeatsAtomic(showId, ['G2', 'G3', 'G4'], 'res_u2', 'user_2', 300_000);
  assert.equal(user2.success, false, 'Batch must fail if any seat is contested');
  assert.equal(user2.success === false && user2.conflictedSeat, 'G3');

  assert.equal(seatHoldStore.isSeatHeld(showId, 'G2'), false, 'G2 must remain free');
  assert.equal(seatHoldStore.isSeatHeld(showId, 'G4'), false, 'G4 must remain free');
  assert.equal(seatHoldStore.isSeatHeld(showId, 'G3'), true, 'G3 remains held by User 1');
});

test('Concurrency: release by owner never frees another user\'s newer hold', async () => {
  const seatHoldStore = new SeatHoldStore();
  await seatHoldStore.holdSeatsAtomic('s', ['A1'], 'res_b', 'user_b', 300_000);

  seatHoldStore.releaseSeatsOwnedBy('s', ['A1'], 'user_a');
  assert.equal(seatHoldStore.isSeatHeld('s', 'A1'), true);

  seatHoldStore.releaseSeatsOwnedBy('s', ['A1'], 'user_b');
  assert.equal(seatHoldStore.isSeatHeld('s', 'A1'), false);
});
