import 'dotenv/config';
import { z } from 'zod';

const boolFromEnv = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  WS_PORT: z.coerce.number().int().positive().default(4001),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  WORKER_ID: z.string().min(1).default(`worker-${process.pid}`),

  CORS_ORIGINS: z.string().default('http://localhost:5173'),

  DATABASE_URL: z.string().optional().default(''),
  DATABASE_SSL: boolFromEnv,
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

  REDIS_URL: z.string().optional().default(''),

  JWT_SECRET: z.string().min(1).default('dev-only-change-me-to-a-long-random-secret'),
  JWT_EXPIRES_IN: z.string().default('24h'),

  SIMULATOR_MATCH_ID: z.string().min(1).default('demo'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).default(3000),

  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(50).default(250),
  OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),

  AI_ENABLED: boolFromEnv,
  LLM_PROVIDER: z.string().trim().min(1).default('gemini'),
  LLM_API_KEY: z.string().optional().default(''),
  LLM_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(15_000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const data = parsed.data;

if (data.NODE_ENV === 'production') {
  const missing = [];
  if (!data.DATABASE_URL) missing.push('DATABASE_URL');
  if (!data.REDIS_URL) missing.push('REDIS_URL');
  if (data.JWT_SECRET.startsWith('dev-only-')) missing.push('JWT_SECRET');
  if (missing.length > 0) {
    console.error(`Missing required production environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }
}

export const env = {
  ...data,
  corsOrigins: data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};

/**
 * Shared domain conventions enforced across API, workers, and frontend.
 */
export const CONVENTIONS = {
  /** 1-based numbering: over 1 is the 1st over, ball 1 is the 1st legal ball. */
  NUMBERING: 'one-based',
  BALLS_PER_OVER: 6,
  DEMO_MATCH_ID: 'demo',
  PREDICTION_BUCKETS: ['0-5', '6-10', '11+'],
  CHAT_RATE_LIMIT_MAX: 5,
  CHAT_RATE_LIMIT_WINDOW_SECONDS: 10,
};
