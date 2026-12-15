import { createHash, randomBytes } from 'node:crypto';
import { toDate } from '../../utils/pg-values.js';
import type { AuthenticatedSession, NewSession, SessionMeta } from './auth.types.js';
import { SESSION_MAX_AGE_MS, SESSION_TOUCH_INTERVAL_MS, SESSION_TTL_MS } from './session.constants.js';
import { sessionsRepository } from './sessions.repository.js';

const MAX_USER_AGENT_LENGTH = 255;

/** SHA-256 of the cookie token. High-entropy random input, so no salt or slow hash is needed. */
export const hashSessionToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export const sessionsService = {
  /** Starts a session. Always creates a new token, so a pre-login cookie is never reused (no fixation). */
  async create(userId: string, meta: SessionMeta = {}): Promise<NewSession> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await sessionsRepository.insert({
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt,
      userAgent: meta.userAgent?.slice(0, MAX_USER_AGENT_LENGTH) ?? null,
      ip: meta.ip ?? null,
    });
    return { token, expiresAt };
  },

  /** Returns the session's user, or null when the token is unknown or expired. */
  async authenticate(token: string): Promise<AuthenticatedSession | null> {
    const row = await sessionsRepository.findActiveByTokenHash(hashSessionToken(token));
    if (!row) return null;

    const now = Date.now();
    let expiresAt = toDate(row.expiresAt);
    let renewed = false;
    if (now - toDate(row.lastSeenAt).getTime() > SESSION_TOUCH_INTERVAL_MS) {
      const cap = toDate(row.createdAt).getTime() + SESSION_MAX_AGE_MS;
      expiresAt = new Date(Math.min(now + SESSION_TTL_MS, cap));
      await sessionsRepository.touch(row.id, expiresAt);
      renewed = true;
    }
    return { user: { sub: row.userId, role: row.role, sessionId: row.id }, renewed, expiresAt };
  },

  /** Ends one session. Safe to call with an unknown token. */
  async destroy(token: string): Promise<void> {
    await sessionsRepository.deleteByTokenHash(hashSessionToken(token));
  },

  /** Ends every session of a user ("log out everywhere", password change). */
  destroyAllForUser: (userId: string): Promise<number> => sessionsRepository.deleteAllForUser(userId),

  purgeExpired: (): Promise<number> => sessionsRepository.deleteExpired(),
};
