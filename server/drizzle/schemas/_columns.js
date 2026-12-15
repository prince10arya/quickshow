import { timestamp } from 'drizzle-orm/pg-core';

export const ts = (name) => timestamp(name, { withTimezone: true });
export const createdAt = () => ts('created_at').defaultNow().notNull();
export const updatedAt = () =>
  ts('updated_at')
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date());
