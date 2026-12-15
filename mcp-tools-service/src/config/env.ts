import 'dotenv/config';
import { z } from 'zod';

/** Treats an empty string (e.g. `PORT=` in a .env file) as "not set". */
const blankToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.preprocess(blankToUndefined, z.coerce.number().int().positive().default(3002)),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_POOL_MAX: z.preprocess(blankToUndefined, z.coerce.number().int().positive().default(5)),
  CHAT_TIME_ZONE: z.preprocess(blankToUndefined, z.string().default('Asia/Kolkata')),
  MCP_TRANSPORT: z.preprocess(blankToUndefined, z.enum(['sse', 'stdio']).default('sse')),
  VERCEL: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`).join('\n');
  // stderr only: stdout belongs to the MCP protocol in stdio mode.
  console.error(`[MCP Tools Service] Invalid environment configuration:\n${problems}`);
  process.exit(1);
}

export const env: Env = parsed.data;
