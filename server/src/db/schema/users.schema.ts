import { pgTable, uuid, text, uniqueIndex, index } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { createdAt, ts, updatedAt } from './_columns.js';
import { userRoleEnum } from './enums.schema.js';

export const usersTable = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(), // stored lowercase by the app; uniqueness is case-insensitive
    passwordHash: text('password_hash').notNull(),
    image: text('image').notNull().default(''),
    role: userRoleEnum('role').notNull().default('user'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => ({
    emailUq: uniqueIndex('users_email_uq').on(sql`lower(${t.email})`),
  })
);

// Server-side login sessions. The browser holds an opaque random token in an httpOnly cookie;
// only its SHA-256 hash is stored, so a leaked table cannot be replayed as cookies.
export const sessionsTable = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: createdAt(),
    lastSeenAt: ts('last_seen_at').defaultNow().notNull(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => ({
    tokenHashUq: uniqueIndex('sessions_token_hash_uq').on(t.tokenHash),
    userIdx: index('sessions_user_idx').on(t.userId),
    expiresIdx: index('sessions_expires_idx').on(t.expiresAt),
  })
);
