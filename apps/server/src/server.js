import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { closePool } from './lib/db.js';
import { closeRedisClients } from './lib/redis.js';

const app = createApp();
const server = http.createServer(app);

server.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      corsOrigins: env.corsOrigins,
      dbConfigured: Boolean(env.DATABASE_URL),
      redisConfigured: Boolean(env.REDIS_URL),
      aiEnabled: env.AI_ENABLED,
    },
    'REST API server listening'
  );
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down REST API server');

  server.close(async () => {
    await Promise.allSettled([closePool(), closeRedisClients()]);
    logger.info('REST API server stopped cleanly');
    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
