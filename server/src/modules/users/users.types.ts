export const USER_ROLES = ['user', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Public user shape. `_id` is kept for client compatibility (it was the Mongo id). */
// `type` aliases (not interfaces) so they satisfy the `Record<string, unknown>` row constraint of `db.execute<T>()`.
export type PublicUser = {
  _id: string;
  name: string;
  email: string;
  image: string;
  role: UserRole;
};

export type UserRecord = PublicUser & { passwordHash: string };

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash: string;
  image?: string;
}
