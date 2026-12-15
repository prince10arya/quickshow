export type IdempotencyStatus = 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface IdempotencyRecord {
  key: string;
  requestHash: string;
  status: IdempotencyStatus;
  responseStatus: number | null;
  responseBody: unknown;
  expiresAt: Date;
}

/** Outcome of trying to take the lock for an idempotency key. */
export type AcquireResult =
  | { status: 'NEW' }
  | { status: 'CACHED'; record: IdempotencyRecord }
  | { status: 'IN_PROGRESS' }
  | { status: 'HASH_MISMATCH' };

export const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
