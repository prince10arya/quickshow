import { createHash } from 'node:crypto';
import { idempotencyRepository } from './idempotency.repository.js';
import { DEFAULT_IDEMPOTENCY_TTL_MS, type AcquireResult } from './idempotency.types.js';

const MAX_ACQUIRE_ATTEMPTS = 3;

/** Postgres-backed idempotency records (table `idempotency_keys`). */
export class IdempotencyService {
  constructor(private readonly repo = idempotencyRepository) {}

  /** SHA-256 of the request content (method, path, body). Pure, so it stays synchronous. */
  hashRequest(method: string, path: string, body: unknown = {}): string {
    const raw = `${method.toUpperCase()}:${path}:${JSON.stringify(body ?? {})}`;
    return createHash('sha256').update(raw).digest('hex');
  }

  /**
   * Tries to take the lock for a key.
   * NEW: the caller owns it and must call `complete` or `abort`.
   * CACHED / IN_PROGRESS / HASH_MISMATCH: someone used the key before.
   */
  async acquire(key: string, requestHash: string, ttlMs = DEFAULT_IDEMPOTENCY_TTL_MS): Promise<AcquireResult> {
    for (let attempt = 0; attempt < MAX_ACQUIRE_ATTEMPTS; attempt += 1) {
      if (await this.repo.tryAcquire(key, requestHash, new Date(Date.now() + ttlMs))) {
        return { status: 'NEW' };
      }

      const existing = await this.repo.findActive(key);
      // Deleted or expired between the insert and the read: try to take it again.
      if (!existing) continue;

      if (existing.requestHash !== requestHash) return { status: 'HASH_MISMATCH' };
      if (existing.status === 'COMPLETED') return { status: 'CACHED', record: existing };
      if (existing.status === 'PROCESSING') return { status: 'IN_PROGRESS' };
      // FAILED records are retryable: reclaim them.
      await this.repo.deleteFailed(key);
    }
    return { status: 'IN_PROGRESS' };
  }

  /** Stores the response so identical retries are replayed. */
  async complete(key: string, responseStatus: number, responseBody: unknown): Promise<void> {
    await this.repo.markCompleted(key, responseStatus, responseBody);
  }

  /** Releases the key after a failed attempt so the client can retry. */
  async abort(key: string): Promise<void> {
    await this.repo.deleteProcessing(key);
  }

  /** Deletes expired rows. Reads already ignore them; run this from a scheduled job. */
  async purgeExpired(): Promise<number> {
    return this.repo.purgeExpired();
  }

  /** Removes every record (test isolation). */
  async clear(): Promise<void> {
    await this.repo.deleteAll();
  }
}

export const idempotencyService = new IdempotencyService();
