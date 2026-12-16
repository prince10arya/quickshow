import 'dotenv/config';
import { z } from 'zod';
import { parseClientOrigins } from './client-origins.js';

const booleanString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const MIN_JWT_SECRET_LENGTH = 32;
/** Only used outside production, so a missing secret never silently weakens a deployed server. */
const DEV_JWT_SECRET = 'quickshow-dev-only-jwt-secret-do-not-use-in-production';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    /** Browser origin(s) allowed to call the API. Comma-separated; trailing slashes and paths are ignored. */
    CLIENT_URL: z.string().optional(),

    /** Signs login JWTs (HS256). Required in production; development and test fall back to a fixed dev secret. */
    JWT_SECRET: z.string().optional(),

    // Postgres
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DB_POOL_MAX: z.coerce.number().int().positive().default(10),

    // Payments
    DUMMY_PAYMENT: booleanString,
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),

    // Catalog provider (RapidAPI IMDb)
    IMDB_API_KEY: z.string().optional(),
    HOST: z.string().optional(),

    // Chat / LLM
    CHAT_PROVIDER: z.string().optional(),
    CHAT_MODEL: z.string().optional(),
    CHAT_TIME_ZONE: z.string().default('Asia/Kolkata'),
    CHAT_MONTHLY_BUDGET_USD: z.coerce.number().default(10),
    CHAT_REQUEST_RESERVE_USD: z.coerce.number().default(0.01),
    CHAT_INPUT_USD_PER_MILLION: z.coerce.number().default(0.075),
    CHAT_OUTPUT_USD_PER_MILLION: z.coerce.number().default(0.3),
    USE_OLLAMA: z.string().optional(),
    OLLAMA_BASE_URL: z.string().optional(),
    OLLAMA_MODEL: z.string().optional(),
    NVIDIA_API_KEY: z.string().optional(),
    NVIDIA_BASE_URL: z.string().optional(),
    NVIDIA_MODEL: z.string().optional(),
    OPENROUTER_BASE_URL: z.string().optional(),
    GROQ_API_KEY: z.string().optional(),

    // MCP tools service
    MCP_SERVER_URL: z.string().optional(),
    MCP_TRANSPORT: z.string().optional(),

    VERCEL: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production' && (value.JWT_SECRET?.length ?? 0) < MIN_JWT_SECRET_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: `JWT_SECRET is required in production and must be at least ${MIN_JWT_SECRET_LENGTH} characters`,
      });
    }
    // CORS needs the exact client origin, so production must not guess it.
    if (value.NODE_ENV === 'production' && !value.CLIENT_URL?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['CLIENT_URL'], message: 'CLIENT_URL is required in production' });
      return;
    }
    try {
      parseClientOrigins(value.CLIENT_URL);
    } catch (error) {
      ctx.addIssue({ code: 'custom', path: ['CLIENT_URL'], message: (error as Error).message });
    }
  })
  .transform((value) => ({
    ...value,
    JWT_SECRET: value.JWT_SECRET || DEV_JWT_SECRET,
    CLIENT_ORIGINS: parseClientOrigins(value.CLIENT_URL),
  }));

export type Env = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Invalid environment configuration:\n${problems}`);
}

export const env: Readonly<Env> = Object.freeze(parsed.data);
