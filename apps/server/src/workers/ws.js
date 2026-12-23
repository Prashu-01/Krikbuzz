import { env } from '../config/env.js';
import { closePool, isDbConfigured } from '../lib/db.js';
import { isRedisConfigured } from '../lib/redis.js';
import { createChildLogger } from '../lib/logger.js';
import { createWebSocketHub } from '../modules/realtime/hub.js';

const log = createChildLogger({ process: 'ws-hub' });
let hub = null;

async function start() {
  if (!isDbConfigured() || !isRedisConfigured()) {
    log.error('Both DATABASE_URL and REDIS_URL must be configured in apps/server/.env');
    process.exit(1);
  }

  hub = await createWebSocketHub({
    port: env.WS_PORT,
    workerId: env.WORKER_ID,
  });
}

async function shutdown(signal) {
  log.info({ signal }, 'Shutting down WebSocket Hub');
  if (hub) {
    await hub.close();
  }
  await closePool();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  log.error({ err }, 'WebSocket Hub crashed on startup');
  process.exit(1);
});
