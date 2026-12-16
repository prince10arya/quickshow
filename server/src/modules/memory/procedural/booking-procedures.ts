/**
 * Procedural memory: the booking procedures the agent is allowed to follow, as data.
 *
 * Read-only discovery runs through agent tools. Everything that writes (holding seats, payment, cancellation) is run by a
 * domain service after the user's explicit approval, so no procedure here hands a mutating tool to the agent.
 *
 * This registry is the single description of "what may happen when". It is consulted through `evaluateToolCall` and
 * `checkPreconditions`; wiring those into the live agent loop is a separate step (see `docs/architecture/agent-architecture.md`).
 */
import { BOOKING_SESSION_STATUS as S, type BookingSession, type BookingSessionStatus } from '../../booking-sessions/booking-session.types.js';

export const PROCEDURE_ID = {
  MOVIE_DISCOVERY: 'movie_discovery',
  GENRE_SEARCH: 'genre_based_movie_search',
  SHOW_DISCOVERY: 'show_discovery',
  AVAILABILITY_VERIFICATION: 'availability_verification',
  SEAT_RECOMMENDATION: 'seat_recommendation',
  CONTIGUOUS_SEAT_SELECTION: 'contiguous_seat_selection',
  PREFERENCE_AWARE_SEAT_SELECTION: 'preference_aware_seat_selection',
  BOOKING_CONFIRMATION: 'booking_confirmation',
  SEAT_RESERVATION: 'seat_reservation',
  PAYMENT_VERIFICATION: 'payment_verification',
  BOOKING_CANCELLATION: 'booking_cancellation',
  FAILURE_RECOVERY: 'failure_recovery',
} as const;
export type ProcedureId = (typeof PROCEDURE_ID)[keyof typeof PROCEDURE_ID];

/** Who performs the procedure's work: the agent through a read-only tool, or a backend domain service. */
export type ProcedureExecutor = 'agent_tool' | 'domain_service';

/** What starts it. `user_approval` means the user explicitly said yes to a specific proposal. */
export type ProcedureTrigger = 'user_message' | 'user_approval' | 'payment_webhook' | 'system';

/** Facts the session must hold before the procedure may run. */
export type SessionRequirement =
  | 'showId'
  | 'selectedSeats'
  | 'pending:seat_reservation'
  | 'pending:booking_cancellation';

export interface ProcedureTransition {
  from: BookingSessionStatus;
  to: BookingSessionStatus;
}

export interface BookingProcedure {
  id: ProcedureId;
  title: string;
  /** `planned` procedures are documented but not implemented yet: they grant no tools. */
  availability: 'available' | 'planned';
  executor: ProcedureExecutor;
  trigger: ProcedureTrigger;
  /** MCP tool names the agent may call for this procedure. Empty for domain-service procedures. */
  tools: readonly string[];
  /** Whether it changes inventory, money or booking state. */
  mutating: boolean;
  /** Whether the user must explicitly approve this exact action before it runs. */
  requiresUserAuthorization: boolean;
  requiredInputs: readonly string[];
  preconditions: {
    statuses: readonly BookingSessionStatus[];
    requires: readonly SessionRequirement[];
  };
  steps: readonly string[];
  expectedOutput: string;
  validationRules: readonly string[];
  failureConditions: readonly string[];
  /** The procedure to follow when this one fails, or null when failure ends the flow. */
  recovery: ProcedureId | null;
  recoverySteps: readonly string[];
  /** Session status changes this procedure may cause. Each must exist in the state machine's transition table. */
  permittedTransitions: readonly ProcedureTransition[];
}

const OPEN_STATUSES = [
  S.BROWSING,
  S.MOVIE_SELECTED,
  S.SHOW_SELECTED,
  S.AVAILABILITY_CHECKED,
  S.SEATS_SELECTED,
  S.REVIEW,
] as const satisfies readonly BookingSessionStatus[];

const BOOKING_PROCEDURES: readonly BookingProcedure[] = [
  {
    id: PROCEDURE_ID.MOVIE_DISCOVERY,
    title: 'Movie discovery',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: ['list_all_movies', 'get_movie_details'],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['movie title (for details)'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['List what is playing or fetch one movie', 'Show the movie widget', 'Record the movie when one is chosen'],
    expectedOutput: 'Movies from the catalog, never invented.',
    validationRules: ['Only quote titles, ratings and runtimes that a tool returned'],
    failureConditions: ['Movie not found', 'Catalog unavailable'],
    recovery: null,
    recoverySteps: ['Say the movie was not found and offer the list of what is playing'],
    permittedTransitions: [
      { from: S.BROWSING, to: S.MOVIE_SELECTED },
      { from: S.MOVIE_SELECTED, to: S.MOVIE_SELECTED },
    ],
  },
  {
    id: PROCEDURE_ID.GENRE_SEARCH,
    title: 'Genre-based movie search',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: ['list_movies_by_genre'],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['genre'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['Map the request to a genre', 'List movies of that genre', 'Show the movie widget'],
    expectedOutput: 'Movies of the requested genre.',
    validationRules: ['Genre must be one the catalog knows'],
    failureConditions: ['Unknown genre', 'No movies in the genre'],
    recovery: PROCEDURE_ID.MOVIE_DISCOVERY,
    recoverySteps: ['Fall back to everything that is playing'],
    permittedTransitions: [],
  },
  {
    id: PROCEDURE_ID.SHOW_DISCOVERY,
    title: 'Show discovery',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: ['search_upcoming_shows'],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['movie title', 'date (optional, YYYY-MM-DD)'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['Search upcoming shows for the movie and date', 'Show the showtimes widget', 'Record the show when exactly one matches'],
    expectedOutput: 'Upcoming shows with times, prices and seats left.',
    validationRules: ['Only quote showtimes and prices a tool returned', 'Times are in the cinema time zone'],
    failureConditions: ['No upcoming shows', 'Movie not found'],
    recovery: PROCEDURE_ID.MOVIE_DISCOVERY,
    recoverySteps: ['Offer another date or another movie'],
    permittedTransitions: [
      { from: S.BROWSING, to: S.SHOW_SELECTED },
      { from: S.MOVIE_SELECTED, to: S.SHOW_SELECTED },
    ],
  },
  {
    id: PROCEDURE_ID.AVAILABILITY_VERIFICATION,
    title: 'Availability verification',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: ['check_show_availability'],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['showId'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['Read live seat occupancy for the show'],
    expectedOutput: 'Live availability counts. Never cached or remembered as knowledge.',
    validationRules: ['showId must come from a search result', 'Availability is read fresh every time'],
    failureConditions: ['Show not found or already started', 'Show sold out'],
    recovery: PROCEDURE_ID.SHOW_DISCOVERY,
    recoverySteps: ['Offer other shows of the same movie'],
    permittedTransitions: [
      { from: S.SHOW_SELECTED, to: S.AVAILABILITY_CHECKED },
      { from: S.AVAILABILITY_CHECKED, to: S.AVAILABILITY_CHECKED },
    ],
  },
  {
    id: PROCEDURE_ID.SEAT_RECOMMENDATION,
    title: 'Seat recommendation',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: [],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['showId', 'ticket count (1 to 5)'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: [
      'Generate valid seat groups from live availability',
      'Apply hard constraints (availability, count, adjacency, accessibility, budget)',
      'Rank the valid groups by preference when preference-aware selection is available',
    ],
    expectedOutput: 'Seat groups that satisfy every hard constraint, with a short reason each.',
    validationRules: ['Hard constraints are never relaxed without asking the user', 'Seats are revalidated before any hold'],
    failureConditions: ['No group satisfies the hard constraints'],
    recovery: PROCEDURE_ID.FAILURE_RECOVERY,
    recoverySteps: ['Say which constraint cannot be met and offer alternatives'],
    permittedTransitions: [],
  },
  {
    id: PROCEDURE_ID.CONTIGUOUS_SEAT_SELECTION,
    title: 'Contiguous seat selection',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: ['suggest_contiguous_seats'],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['showId', 'ticket count (1 to 5)'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['Find a run of adjacent free seats in one row', 'Show the seat picker widget', 'Log the recommendation exposure'],
    expectedOutput: 'Seats side by side, or none when no row has room.',
    validationRules: ['Seat ids match A1 to J9', 'Count equals the requested tickets'],
    failureConditions: ['No row has enough adjacent free seats', 'Show not found'],
    recovery: PROCEDURE_ID.FAILURE_RECOVERY,
    recoverySteps: ['Let the user pick seats on the layout, or offer another show'],
    permittedTransitions: [
      { from: S.SHOW_SELECTED, to: S.SEATS_SELECTED },
      { from: S.AVAILABILITY_CHECKED, to: S.SEATS_SELECTED },
      { from: S.SEATS_SELECTED, to: S.SEATS_SELECTED },
    ],
  },
  {
    id: PROCEDURE_ID.PREFERENCE_AWARE_SEAT_SELECTION,
    title: 'Preference-aware seat selection',
    availability: 'planned',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: [],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['showId', 'ticket count', 'resolved seat preferences'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['Generate valid groups', 'Rank them with the resolved preferences', 'Explain why the top groups fit'],
    expectedOutput: 'Ranked valid groups; unmet preferences are named.',
    validationRules: ['Preferences never override availability or mandatory constraints'],
    failureConditions: ['No valid group'],
    recovery: PROCEDURE_ID.FAILURE_RECOVERY,
    recoverySteps: ['Name the preference that cannot be met and offer the closest alternatives'],
    permittedTransitions: [],
  },
  {
    id: PROCEDURE_ID.BOOKING_CONFIRMATION,
    title: 'Booking confirmation',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'user_message',
    tools: ['prepare_booking_summary'],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['showId', 'ticket count', 'seats'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['Verify the show and seats against live data', 'Compute the price from the show, never from the model', 'Present the summary card and wait'],
    expectedOutput: 'A verified summary the user can approve. Nothing is held or charged yet.',
    validationRules: ['Price and seats come from the verified summary', 'The model never states a total of its own'],
    failureConditions: ['Seats taken meanwhile', 'Show no longer bookable'],
    recovery: PROCEDURE_ID.FAILURE_RECOVERY,
    recoverySteps: ['Tell the user what changed and recommend seats again'],
    permittedTransitions: [
      { from: S.SEATS_SELECTED, to: S.REVIEW },
      { from: S.REVIEW, to: S.REVIEW },
    ],
  },
  {
    id: PROCEDURE_ID.SEAT_RESERVATION,
    title: 'Seat reservation',
    availability: 'available',
    executor: 'domain_service',
    trigger: 'user_approval',
    tools: [],
    mutating: true,
    requiresUserAuthorization: true,
    requiredInputs: ['showId', 'seatIds', 'idempotency key'],
    preconditions: { statuses: [S.REVIEW], requires: ['showId', 'selectedSeats', 'pending:seat_reservation'] },
    steps: ['Revalidate availability', 'Hold the seats with an expiry', 'Return the reservation and its deadline'],
    expectedOutput: 'A held reservation with an expiry, or a clear refusal.',
    validationRules: ['The approval refers to exactly these seats and this show', 'A retried request returns the same reservation'],
    failureConditions: ['Seat taken by someone else', 'Seat limit exceeded', 'Stale approval'],
    recovery: PROCEDURE_ID.FAILURE_RECOVERY,
    recoverySteps: ['Release anything held and recommend seats again'],
    permittedTransitions: [],
  },
  {
    id: PROCEDURE_ID.PAYMENT_VERIFICATION,
    title: 'Payment verification',
    availability: 'available',
    executor: 'domain_service',
    trigger: 'payment_webhook',
    tools: [],
    mutating: true,
    requiresUserAuthorization: false,
    requiredInputs: ['verified payment event'],
    preconditions: { statuses: [S.REVIEW], requires: ['showId', 'selectedSeats'] },
    steps: ['Verify the payment provider signature', 'Confirm the booking once, idempotently', 'Mark the session confirmed'],
    expectedOutput: 'A confirmed booking. Only the verified payment event can cause this.',
    validationRules: ['Never triggered by model text or a client claim', 'A duplicate event is a no-op'],
    failureConditions: ['Signature invalid', 'Payment failed or expired', 'Reservation expired before payment'],
    recovery: PROCEDURE_ID.FAILURE_RECOVERY,
    recoverySteps: ['Release the hold and offer to start again'],
    permittedTransitions: [{ from: S.REVIEW, to: S.CONFIRMED }],
  },
  {
    id: PROCEDURE_ID.BOOKING_CANCELLATION,
    title: 'Booking cancellation',
    availability: 'available',
    executor: 'domain_service',
    trigger: 'user_approval',
    tools: [],
    mutating: true,
    requiresUserAuthorization: true,
    requiredInputs: ['booking or reservation id'],
    preconditions: { statuses: OPEN_STATUSES, requires: ['pending:booking_cancellation'] },
    steps: ['Check the refund policy', 'Release held seats or start the refund', 'Cancel the session'],
    expectedOutput: 'A cancelled reservation or booking, with the refund outcome the policy gave.',
    validationRules: ['Only the owner may cancel', 'The refund outcome comes from the policy, not the model'],
    failureConditions: ['Not cancellable any more', 'Not the owner'],
    recovery: null,
    recoverySteps: ['Explain why it cannot be cancelled'],
    permittedTransitions: OPEN_STATUSES.map((from) => ({ from, to: S.CANCELLED })),
  },
  {
    id: PROCEDURE_ID.FAILURE_RECOVERY,
    title: 'Failure recovery',
    availability: 'available',
    executor: 'agent_tool',
    trigger: 'system',
    tools: [],
    mutating: false,
    requiresUserAuthorization: false,
    requiredInputs: ['what failed'],
    preconditions: { statuses: OPEN_STATUSES, requires: [] },
    steps: ['Say plainly what failed', 'Drop selections that are no longer valid', 'Re-check availability', 'Recommend new options'],
    expectedOutput: 'The user knows what happened and has a next step. No selection that is no longer valid survives.',
    validationRules: ['Never retry a mutating step on the model\'s own initiative'],
    failureConditions: ['Nothing left to offer'],
    recovery: null,
    recoverySteps: ['Offer to browse other movies or shows'],
    permittedTransitions: [
      { from: S.REVIEW, to: S.SEATS_SELECTED },
      { from: S.SEATS_SELECTED, to: S.AVAILABILITY_CHECKED },
      { from: S.AVAILABILITY_CHECKED, to: S.SHOW_SELECTED },
    ],
  },
];

const BY_ID: ReadonlyMap<ProcedureId, BookingProcedure> = new Map(BOOKING_PROCEDURES.map((p) => [p.id, p]));

export const listProcedures = (): readonly BookingProcedure[] => BOOKING_PROCEDURES;

export const getProcedure = (id: ProcedureId): BookingProcedure => {
  const procedure = BY_ID.get(id);
  if (!procedure) throw new Error(`Unknown booking procedure: ${id}`);
  return procedure;
};

/** The available procedure that owns an agent tool, or null for a tool no procedure grants. */
export const procedureForTool = (toolName: string): BookingProcedure | null =>
  BOOKING_PROCEDURES.find((p) => p.availability === 'available' && p.tools.includes(toolName)) ?? null;

export type PreconditionCheck = { ok: true } | { ok: false; reasons: string[] };

type SessionView = Pick<BookingSession, 'status' | 'showId' | 'selectedSeats' | 'pendingConfirmation'>;

const requirementMet = (requirement: SessionRequirement, session: SessionView): boolean => {
  switch (requirement) {
    case 'showId':
      return Boolean(session.showId);
    case 'selectedSeats':
      return session.selectedSeats.length > 0;
    case 'pending:seat_reservation':
      return session.pendingConfirmation?.action === 'seat_reservation';
    case 'pending:booking_cancellation':
      return session.pendingConfirmation?.action === 'booking_cancellation';
  }
};

/** Whether the session is in a state where the procedure may run. A missing session fails every procedure that needs one. */
export const checkPreconditions = (procedure: BookingProcedure, session: SessionView | null): PreconditionCheck => {
  const reasons: string[] = [];
  if (!session) {
    return { ok: false, reasons: ['There is no active booking session.'] };
  }
  if (!procedure.preconditions.statuses.includes(session.status)) {
    reasons.push(`"${procedure.title}" cannot run while the booking is ${session.status}.`);
  }
  for (const requirement of procedure.preconditions.requires) {
    if (!requirementMet(requirement, session)) reasons.push(`Missing: ${requirement}.`);
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

export type ToolDecision =
  | { allowed: true; procedure: BookingProcedure }
  | { allowed: false; reason: string; procedure: BookingProcedure | null };

/**
 * Whether the agent may call a tool now. Default deny: a tool no available procedure grants, and any procedure that
 * mutates or needs the user's approval, is refused. (A tool such as `prepare_booking_summary` only builds a summary.)
 */
export const evaluateToolCall = (toolName: string, session: SessionView | null): ToolDecision => {
  const procedure = procedureForTool(toolName);
  if (!procedure) return { allowed: false, reason: `No booking procedure grants the tool "${toolName}".`, procedure: null };
  if (procedure.executor !== 'agent_tool' || procedure.mutating || procedure.requiresUserAuthorization) {
    return { allowed: false, reason: `"${procedure.title}" is run by a backend service after the user approves.`, procedure };
  }
  const check = checkPreconditions(procedure, session);
  if (!check.ok) return { allowed: false, reason: check.reasons.join(' '), procedure };
  return { allowed: true, procedure };
};

/** Tool names the agent may call in this session, in registry order. */
export const toolsAllowedFor = (session: SessionView | null): string[] =>
  BOOKING_PROCEDURES.flatMap((p) => p.tools).filter((tool) => evaluateToolCall(tool, session).allowed);

export const isTransitionPermitted = (id: ProcedureId, from: BookingSessionStatus, to: BookingSessionStatus): boolean =>
  getProcedure(id).permittedTransitions.some((t) => t.from === from && t.to === to);
