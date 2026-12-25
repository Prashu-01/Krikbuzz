import { createClient } from 'redis';
import { env } from '../config/env.js';
import { logger } from './logger.js';
import { metrics } from './metrics.js';

let commandClient = null;
let publisherClient = null;

export function isRedisConfigured() {
  return Boolean(env.REDIS_URL);
}

/**
 * Creates a node-redis client compatible with both local Docker Redis
 * (`redis://localhost:6379`) and Redis Cloud (`redis://` or `rediss://`).
 */
export function createRedisClient(label = 'default') {
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL is not configured in apps/server/.env');
  }

  const client = createClient({
    url: env.REDIS_URL,
    socket: {
      reconnectStrategy: (retries) => {
        if (retries > 20) {
          logger.error({ redisClient: label, retries }, 'Redis reconnect limit reached');
          return new Error('Redis reconnect limit reached');
        }
        return Math.min(retries * 200, 3000);
      },
    },
  });

  client.on('error', (err) => {
    metrics.inc('redisErrorsTotal');
    logger.error({ err: err.message, redisClient: label }, 'Redis client error');
  });

  client.on('ready', () => {
    logger.info({ redisClient: label }, 'Redis client ready');
  });

  return client;
}

export async function getRedisClient() {
  if (!commandClient) {
    commandClient = createRedisClient('command');
    await commandClient.connect();
  }
  return commandClient;
}

export async function getRedisPublisher() {
  if (!publisherClient) {
    publisherClient = createRedisClient('publisher');
    await publisherClient.connect();
  }
  return publisherClient;
}

export function matchChannel(matchId) {
  return `match:${matchId}:events`;
}

export async function checkRedisHealth() {
  if (!isRedisConfigured()) {
    return { status: 'unconfigured' };
  }
  try {
    const start = Date.now();
    const client = await getRedisClient();
    const pong = await client.ping();
    return { status: pong === 'PONG' ? 'ok' : 'degraded', latencyMs: Date.now() - start };
  } catch (err) {
    logger.warn({ err: err.message }, 'Redis health check failed');
    return { status: 'error', error: err.message };
  }
}

export async function closeRedisClients() {
  const closers = [];
  if (commandClient?.isOpen) {
    closers.push(commandClient.quit());
  }
  if (publisherClient?.isOpen) {
    closers.push(publisherClient.quit());
  }
  commandClient = null;
  publisherClient = null;
  await Promise.allSettled(closers);
}
