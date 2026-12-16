import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALLOWED_STATUS_TRANSITIONS } from '../src/modules/booking-sessions/booking-session.state-machine.js';
import type { BookingSessionStatus } from '../src/modules/booking-sessions/booking-session.types.js';
import {
  PROCEDURE_ID,
  checkPreconditions,
  evaluateToolCall,
  getProcedure,
  isTransitionPermitted,
  listProcedures,
  procedureForTool,
  toolsAllowedFor,
} from '../src/modules/memory/procedural/booking-procedures.js';

/** The read-only tools the MCP service exposes. */
const MCP_TOOLS = [
  'list_all_movies',
  'list_movies_by_genre',
  'get_movie_details',
  'search_upcoming_shows',
  'check_show_availability',
  'suggest_contiguous_seats',
  'prepare_booking_summary',
];

const session = (status: BookingSessionStatus, extra: Record<string, unknown> = {}) => ({
  status,
  showId: null as string | null,
  selectedSeats: [] as string[],
  pendingConfirmation: null,
  ...extra,
});

describe('procedure registry shape', () => {
  it('defines the twelve procedures once each', () => {
    const ids = listProcedures().map((p) => p.id);
    assert.equal(ids.length, 12);
    assert.deepEqual([...new Set(ids)].sort(), Object.values(PROCEDURE_ID).sort());
  });

  it('every procedure is fully described', () => {
    for (const p of listProcedures()) {
      assert.ok(p.title && p.expectedOutput, p.id);
      assert.ok(p.steps.length > 0, `${p.id} steps`);
      assert.ok(p.validationRules.length > 0, `${p.id} validation`);
      assert.ok(p.failureConditions.length > 0, `${p.id} failures`);
      assert.ok(p.recoverySteps.length > 0, `${p.id} recovery steps`);
      assert.ok(p.requiredInputs.length > 0, `${p.id} inputs`);
      assert.ok(p.preconditions.statuses.length > 0, `${p.id} statuses`);
    }
  });

  it('recovery always points at a real procedure', () => {
    for (const p of listProcedures()) {
      if (p.recovery) assert.doesNotThrow(() => getProcedure(p.recovery as never), p.id);
    }
  });

  it('every permitted transition exists in the state machine', () => {
    for (const p of listProcedures()) {
      for (const { from, to } of p.permittedTransitions) {
        const allowed = ALLOWED_STATUS_TRANSITIONS[from] as readonly BookingSessionStatus[];
        assert.ok(allowed.includes(to), `${p.id}: ${from} -> ${to} is not an allowed transition`);
      }
    }
  });
});

describe('procedure registry safety', () => {
  it('only read-only MCP tools are granted, and each to exactly one procedure', () => {
    const granted = listProcedures().flatMap((p) => p.tools);
    assert.deepEqual([...granted].sort(), [...MCP_TOOLS].sort());
  });

  it('mutating procedures are never run by the agent and grant no tools', () => {
    for (const p of listProcedures().filter((x) => x.mutating)) {
      assert.equal(p.executor, 'domain_service', p.id);
      assert.deepEqual(p.tools, [], p.id);
    }
  });

  it('reservation, payment and cancellation are domain-service work; reservation and cancellation need approval', () => {
    for (const id of [PROCEDURE_ID.SEAT_RESERVATION, PROCEDURE_ID.PAYMENT_VERIFICATION, PROCEDURE_ID.BOOKING_CANCELLATION]) {
      assert.equal(getProcedure(id).executor, 'domain_service');
    }
    assert.equal(getProcedure(PROCEDURE_ID.SEAT_RESERVATION).requiresUserAuthorization, true);
    assert.equal(getProcedure(PROCEDURE_ID.BOOKING_CANCELLATION).requiresUserAuthorization, true);
    // Payment is triggered by the verified provider event, never by the user's words or the model.
    assert.equal(getProcedure(PROCEDURE_ID.PAYMENT_VERIFICATION).trigger, 'payment_webhook');
  });

  it('planned procedures grant nothing', () => {
    for (const p of listProcedures().filter((x) => x.availability === 'planned')) {
      assert.deepEqual(p.tools, [], p.id);
    }
  });
});

describe('preconditions', () => {
  it('fail without a session', () => {
    const result = checkPreconditions(getProcedure(PROCEDURE_ID.MOVIE_DISCOVERY), null);
    assert.equal(result.ok, false);
  });

  it('seat reservation needs the review state, a show, seats and the user\'s pending approval', () => {
    const procedure = getProcedure(PROCEDURE_ID.SEAT_RESERVATION);
    assert.equal(checkPreconditions(procedure, session('browsing')).ok, false);

    const ready = session('review', {
      showId: 's1',
      selectedSeats: ['G4'],
      pendingConfirmation: { action: 'seat_reservation' },
    });
    assert.deepEqual(checkPreconditions(procedure, ready), { ok: true });

    const noApproval = checkPreconditions(procedure, { ...ready, pendingConfirmation: null });
    assert.equal(noApproval.ok, false);
    if (!noApproval.ok) assert.ok(noApproval.reasons.some((r) => r.includes('pending:seat_reservation')));

    // An approval for a different action does not count.
    const wrongApproval = checkPreconditions(procedure, { ...ready, pendingConfirmation: { action: 'booking_cancellation' } as never });
    assert.equal(wrongApproval.ok, false);
  });

  it('collects every reason, not just the first', () => {
    const result = checkPreconditions(getProcedure(PROCEDURE_ID.SEAT_RESERVATION), session('browsing'));
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.reasons.length >= 3);
  });

  it('nothing runs once a booking is confirmed, cancelled or expired', () => {
    for (const status of ['confirmed', 'cancelled', 'expired'] as const) {
      for (const tool of MCP_TOOLS) {
        assert.equal(evaluateToolCall(tool, session(status)).allowed, false, `${tool} in ${status}`);
      }
    }
  });
});

describe('tool gating', () => {
  it('allows discovery tools in an open session', () => {
    for (const tool of MCP_TOOLS) {
      const decision = evaluateToolCall(tool, session('browsing'));
      assert.equal(decision.allowed, true, tool);
    }
  });

  it('denies a tool no procedure grants (default deny), including write-style names', () => {
    for (const tool of ['reserve_seats', 'confirm_booking', 'cancel_booking', 'refund_payment', 'unknown']) {
      const decision = evaluateToolCall(tool, session('browsing'));
      assert.equal(decision.allowed, false, tool);
      assert.equal(decision.procedure, null);
    }
  });

  it('denies every tool without a session', () => {
    assert.deepEqual(toolsAllowedFor(null), []);
  });

  it('lists the allowed tools for an open session', () => {
    assert.deepEqual([...toolsAllowedFor(session('seats_selected'))].sort(), [...MCP_TOOLS].sort());
  });

  it('maps tools back to their procedure', () => {
    assert.equal(procedureForTool('suggest_contiguous_seats')?.id, PROCEDURE_ID.CONTIGUOUS_SEAT_SELECTION);
    assert.equal(procedureForTool('prepare_booking_summary')?.id, PROCEDURE_ID.BOOKING_CONFIRMATION);
    assert.equal(procedureForTool('nope'), null);
  });

  it('answers whether a procedure may move the session between two statuses', () => {
    assert.equal(isTransitionPermitted(PROCEDURE_ID.BOOKING_CONFIRMATION, 'seats_selected', 'review'), true);
    assert.equal(isTransitionPermitted(PROCEDURE_ID.BOOKING_CONFIRMATION, 'browsing', 'confirmed'), false);
    assert.equal(isTransitionPermitted(PROCEDURE_ID.PAYMENT_VERIFICATION, 'review', 'confirmed'), true);
  });
});
