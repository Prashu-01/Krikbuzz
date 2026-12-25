import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from './logger.js';

const { Pool } = pg;

let pool = null;

export function isDbConfigured() {
  return Boolean(env.DATABASE_URL);
}

/**
 * Lazily creates and returns the shared PostgreSQL connection pool.
 * PostgreSQL is the durable source of truth for Krikbuzz Live.
 */
export function getPool() {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured in apps/server/.env');
  }

  if (!pool) {
    pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: env.DATABASE_POOL_MAX,
      ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : false,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    pool.on('error', (err) => {
      logger.error({ err }, 'Unexpected error on idle PostgreSQL client');
    });
  }

  return pool;
}

export async function query(text, params) {
  return getPool().query(text, params);
}

/**
 * Runs a callback inside a single PostgreSQL transaction with automatic commit/rollback.
 */
export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDbHealth() {
  if (!isDbConfigured()) {
    return { status: 'unconfigured' };
  }
  try {
    const start = Date.now();
    await getPool().query('SELECT 1');
    return { status: 'ok', latencyMs: Date.now() - start };
  } catch (err) {
    logger.warn({ err: err.message }, 'PostgreSQL health check failed');
    return { status: 'error', error: err.message };
  }
}

export function getPoolStats() {
  if (!pool) {
    return { total: 0, idle: 0, waiting: 0 };
  }
  return {
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
  };
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
