import { env } from '../config/env.js';
import { closePool, isDbConfigured } from '../lib/db.js';
import { closeRedisClients, isRedisConfigured } from '../lib/redis.js';
import { createChildLogger } from '../lib/logger.js';
import {
  publishPendingEvents,
  tryAcquireOutboxLock,
  releaseOutboxLock,
} from '../modules/realtime/outboxPublisher.js';

const log = createChildLogger({ process: 'outbox-worker' });
const basePollMs = env.OUTBOX_POLL_INTERVAL_MS;
const batchSize = env.OUTBOX_BATCH_SIZE;

let stopping = false;
let lockClient = null;
let timer = null;
let consecutiveFailures = 0;

async function ensureLock() {
  if (lockClient) return true;
  lockClient = await tryAcquireOutboxLock();
  if (lockClient) {
    lockClient.on('error', (err) => {
      log.error({ err: err.message }, 'Outbox lock DB client error; will re-acquire');
      lockClient = null;
    });
    log.info('Acquired outbox publisher advisory lock — acting as active publisher');
    return true;
  }
  log.debug('Another outbox worker holds the lock; standing by');
  return false;
}

async function poll() {
  if (stopping) return;
  let nextDelayMs = basePollMs;

  try {
    const isLeader = await ensureLock();
    if (!isLeader) {
      nextDelayMs = Math.max(basePollMs * 4, 1000);
      return;
    }

    const result = await publishPendingEvents({ batchSize });
    if (result.failed > 0) {
      consecutiveFailures += 1;
      nextDelayMs = Math.min(basePollMs * 2 ** consecutiveFailures, 5000);
    } else {
      consecutiveFailures = 0;
      // Drain immediately when a full batch was published
      if (result.scanned === batchSize && result.published > 0) {
        nextDelayMs = 10;
      }
    }
  } catch (err) {
    consecutiveFailures += 1;
    nextDelayMs = Math.min(basePollMs * 2 ** consecutiveFailures, 5000);
    log.error({ err: err.message, nextDelayMs }, 'Outbox poll cycle failed');
    if (err?.code === 'ECONNREFUSED' || err?.code === '57P01' || err?.code === '08006') {
      await releaseOutboxLock(lockClient);
      lockClient = null;
    }
  } finally {
    if (!stopping) {
      timer = setTimeout(poll, nextDelayMs);
    }
  }
}

async function start() {
  if (!isDbConfigured() || !isRedisConfigured()) {
    log.error('Both DATABASE_URL and REDIS_URL must be configured in apps/server/.env');
    process.exit(1);
  }

  log.info({ pollIntervalMs: basePollMs, batchSize }, 'Starting outbox publisher worker');
  await poll();
}

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  if (timer) clearTimeout(timer);
  log.info({ signal }, 'Shutting down outbox publisher worker');
  await releaseOutboxLock(lockClient);
  lockClient = null;
  await Promise.allSettled([closePool(), closeRedisClients()]);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  log.error({ err }, 'Outbox worker crashed on startup');
  process.exit(1);
});
