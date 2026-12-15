import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import type { UserRole } from '../users/users.types.js';

export type ActiveSessionRow = {
  id: string;
  userId: string;
  role: UserRole;
  createdAt: string | Date;
  lastSeenAt: string | Date;
  expiresAt: string | Date;
};

export type InsertSessionInput = {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent: string | null;
  ip: string | null;
};

export const sessionsRepository = {
  async insert(input: InsertSessionInput, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`
      INSERT INTO sessions (user_id, token_hash, expires_at, user_agent, ip)
      VALUES (${input.userId}::uuid, ${input.tokenHash}, ${input.expiresAt.toISOString()}::timestamptz,
              ${input.userAgent}, ${input.ip})
    `);
  },

  /** The role comes from `users`, so a role change applies on the next request. */
  async findActiveByTokenHash(tokenHash: string, executor: DbExecutor = db): Promise<ActiveSessionRow | null> {
    const result = await executor.execute<ActiveSessionRow>(sql`
      SELECT s.id, s.user_id AS "userId", u.role,
             s.created_at AS "createdAt", s.last_seen_at AS "lastSeenAt", s.expires_at AS "expiresAt"
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ${tokenHash}
        AND s.expires_at > now()
    `);
    return result.rows[0] ?? null;
  },

  async touch(id: string, expiresAt: Date, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`
      UPDATE sessions
      SET last_seen_at = now(), expires_at = ${expiresAt.toISOString()}::timestamptz
      WHERE id = ${id}::uuid
    `);
  },

  async deleteByTokenHash(tokenHash: string, executor: DbExecutor = db): Promise<void> {
    await executor.execute(sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`);
  },

  async deleteAllForUser(userId: string, executor: DbExecutor = db): Promise<number> {
    const result = await executor.execute<{ id: string }>(sql`
      DELETE FROM sessions WHERE user_id = ${userId}::uuid RETURNING id
    `);
    return result.rows.length;
  },

  async deleteExpired(executor: DbExecutor = db): Promise<number> {
    const result = await executor.execute<{ id: string }>(sql`
      DELETE FROM sessions WHERE expires_at <= now() RETURNING id
    `);
    return result.rows.length;
  },
};
