import { pgTable, uuid, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { createdAt, updatedAt } from './_columns.js';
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
