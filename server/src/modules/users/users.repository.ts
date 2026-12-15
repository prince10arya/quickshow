import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import type { CreateUserInput, PublicUser, UserRecord } from './users.types.js';

const PUBLIC_COLUMNS = sql`id AS "_id", name, email, image, role`;

export const usersRepository = {
  async findByEmail(email: string, executor: DbExecutor = db): Promise<UserRecord | null> {
    const result = await executor.execute<UserRecord>(sql`
      SELECT ${PUBLIC_COLUMNS}, password_hash AS "passwordHash"
      FROM users
      WHERE lower(email) = lower(${email})
      LIMIT 1
    `);
    return result.rows[0] ?? null;
  },

  async findById(id: string, executor: DbExecutor = db): Promise<PublicUser | null> {
    const result = await executor.execute<PublicUser>(sql`
      SELECT ${PUBLIC_COLUMNS}
      FROM users
      WHERE id = ${id}::uuid
    `);
    return result.rows[0] ?? null;
  },

  async create(input: CreateUserInput, executor: DbExecutor = db): Promise<PublicUser> {
    const result = await executor.execute<PublicUser>(sql`
      INSERT INTO users (name, email, password_hash, image)
      VALUES (${input.name}, lower(${input.email}), ${input.passwordHash}, ${input.image ?? ''})
      RETURNING ${PUBLIC_COLUMNS}
    `);
    return result.rows[0] as PublicUser;
  },

  async count(executor: DbExecutor = db): Promise<number> {
    const result = await executor.execute<{ total: number }>(sql`SELECT COUNT(*)::int AS total FROM users`);
    return result.rows[0]?.total ?? 0;
  },
};
