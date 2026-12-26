import pino from 'pino';
import { env } from '../config/env.js';

/**
 * Structured JSON logger aligned with the system design observability rules.
 * Include matchId, seq, eventId, workerId, and requestId where applicable.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: {
    service: 'krikbuzz-live',
    workerId: env.WORKER_ID,
    env: env.NODE_ENV,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'password',
      'passwordHash',
      'password_hash',
      'authorization',
      'token',
      'DATABASE_URL',
      'REDIS_URL',
      'LLM_API_KEY',
      'apiKey',
      'x-goog-api-key',
    ],
    censor: '[REDACTED]',
  },
});

export function createChildLogger(context = {}) {
  return logger.child(context);
}
