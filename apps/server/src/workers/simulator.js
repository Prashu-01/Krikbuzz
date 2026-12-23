import { env } from '../config/env.js';
import { getPool, closePool, isDbConfigured } from '../lib/db.js';
import { createChildLogger } from '../lib/logger.js';
import { commitDelivery } from '../modules/matches/ballService.js';

const matchId = env.SIMULATOR_MATCH_ID;
const intervalMs = env.SIMULATOR_INTERVAL_MS;
const lockKey = `krikbuzz:simulator:${matchId}`;
const log = createChildLogger({ process: 'simulator-worker', matchId });

let stopping = false;
let lockClient = null;
let hasLock = false;
let timer = null;

async function releaseLock() {
  if (!lockClient) return;
  const client = lockClient;
  lockClient = null;
  const held = hasLock;
  hasLock = false;

  try {
    if (held) {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [lockKey]);
      log.info({ lockKey }, 'Released simulator advisory lock');
    }
  } catch (err) {
    log.warn({ err: err.message }, 'Error releasing advisory lock');
  } finally {
    client.release();
  }
}

async function ensureAdvisoryLock() {
  if (hasLock && lockClient) return true;

  const client = await getPool().connect();
  client.on('error', (err) => {
    log.error({ err: err.message }, 'Advisory lock DB client error; will re-acquire');
    if (lockClient === client) {
      lockClient = null;
      hasLock = false;
    }
  });

  try {
    const res = await client.query(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
      [lockKey]
    );
    const acquired = Boolean(res.rows[0]?.acquired);
    if (acquired) {
      lockClient = client;
      hasLock = true;
      log.info({ lockKey }, 'Acquired simulator advisory lock — acting as active producer');
      return true;
    }
    client.release();
    log.debug({ lockKey }, 'Another simulator instance holds the lock; standing by');
    return false;
  } catch (err) {
    client.release();
    throw err;
  }
}

async function tick() {
  if (stopping) return;

  try {
    const isLeader = await ensureAdvisoryLock();
    if (!isLeader) return;

    await commitDelivery(matchId, null, { source: 'simulator-worker' });
  } catch (err) {
    log.error({ err: err.message }, 'Simulator tick failed; will retry next interval');
    // Drop lock client on connection errors so next tick tries cleanly
    if (err?.code === 'ECONNREFUSED' || err?.code === '57P01' || err?.code === '08006') {
      await releaseLock();
    }
  } finally {
    if (!stopping) {
      timer = setTimeout(tick, intervalMs);
    }
  }
}

async function start() {
  if (!isDbConfigured()) {
    log.error('DATABASE_URL is not configured in apps/server/.env');
    process.exit(1);
  }

  log.info({ intervalMs, lockKey }, 'Starting demo match simulator worker');
  await tick();
}

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  if (timer) clearTimeout(timer);
  log.info({ signal }, 'Shutting down simulator worker');
  await releaseLock();
  await closePool();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  log.error({ err }, 'Simulator worker crashed on startup');
  process.exit(1);
});
