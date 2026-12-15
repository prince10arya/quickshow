import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './drizzle/schemas/index.js',
  out: './drizzle/migrations',
  dbCredentials: {
    // Only needed for db:migrate / db:studio. db:generate works offline.
    url: process.env.DATABASE_URL ?? 'postgres://localhost:5432/quickshow',
  },
  strict: true,
  verbose: true,
});
