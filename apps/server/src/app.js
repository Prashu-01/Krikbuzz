import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env, CONVENTIONS } from './config/env.js';
import { createChildLogger } from './lib/logger.js';
import { checkDbHealth, getPoolStats, isDbConfigured, query } from './lib/db.js';
import { checkRedisHealth } from './lib/redis.js';
import { metrics, evaluateAlerts } from './lib/metrics.js';
import { notFoundHandler, errorHandler } from './lib/errors.js';
import { authRouter } from './modules/auth/index.js';
import { matchesRouter } from './modules/matches/index.js';
import { predictionsRouter } from './modules/predictions/index.js';
import { chatRouter } from './modules/chat/index.js';
import { aiRouter } from './modules/ai/index.js';
import { isLlmConfigured } from './modules/ai/llm.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));

  // Attach correlation/request ID and structured logger to every request
  app.use((req, res, next) => {
    const incomingId = req.get('x-request-id');
    const requestId =
      typeof incomingId === 'string' && incomingId.length > 0 && incomingId.length <= 128
        ? incomingId
        : crypto.randomUUID();

    req.requestId = requestId;
    req.log = createChildLogger({ requestId, method: req.method, path: req.path });
    res.setHeader('x-request-id', requestId);

    const start = Date.now();
    res.on('finish', () => {
      metrics.inc('httpRequestsTotal');
      if (res.statusCode >= 500) metrics.inc('httpErrorsTotal');
      req.log.info(
        { statusCode: res.statusCode, durationMs: Date.now() - start },
        'HTTP request completed'
      );
    });

    next();
  });

  // System design contract: GET /api/health -> { "status": "ok" }
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Readiness check verifying PostgreSQL and Redis configuration/connectivity
  app.get('/api/health/ready', async (_req, res) => {
    const [postgres, redis] = await Promise.all([checkDbHealth(), checkRedisHealth()]);
    const aiConfigured = !env.AI_ENABLED || isLlmConfigured();
    const healthy =
      (postgres.status === 'ok' || postgres.status === 'unconfigured') &&
      (redis.status === 'ok' || redis.status === 'unconfigured') &&
      aiConfigured;

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      conventions: {
        numbering: CONVENTIONS.NUMBERING,
        demoMatchId: CONVENTIONS.DEMO_MATCH_ID,
      },
      services: {
        postgres,
        redis,
        ai: {
          status: !env.AI_ENABLED ? 'deferred' : aiConfigured ? 'enabled' : 'misconfigured',
          provider: env.AI_ENABLED ? env.LLM_PROVIDER : undefined,
          model: env.AI_ENABLED ? env.LLM_MODEL : undefined,
        },
      },
    });
  });

  // Observability metrics & threshold-based alerts (PDF pp. 13–14)
  app.get('/api/metrics', async (_req, res) => {
    const [postgres, redis] = await Promise.all([checkDbHealth(), checkRedisHealth()]);
    const dbPool = getPoolStats();
    let outboxPending = 0;
    let secondsSinceLastDemoBall = null;

    if (isDbConfigured() && postgres.status === 'ok') {
      try {
        const [outboxRes, demoBallRes] = await Promise.all([
          query('SELECT COUNT(*)::int AS pending FROM outbox_events WHERE published_at IS NULL'),
          query(
            `SELECT EXTRACT(EPOCH FROM (NOW() - MAX(created_at))) AS age_seconds
             FROM balls
             WHERE match_id = $1`,
            [CONVENTIONS.DEMO_MATCH_ID]
          ),
        ]);
        outboxPending = outboxRes.rows[0]?.pending ?? 0;
        const rawAge = demoBallRes.rows[0]?.age_seconds;
        secondsSinceLastDemoBall = rawAge === null || rawAge === undefined ? null : Number(rawAge);
      } catch {
        // Leave defaults if query fails transiently
      }
    }

    const snap = metrics.snapshot();
    const alerts = evaluateAlerts({
      outboxPending,
      sequenceGaps: snap.counters.wsSequenceGapsTotal,
      secondsSinceLastDemoBall,
      dbPool,
      dbOk: postgres.status !== 'error',
      redisOk: redis.status !== 'error',
    });

    res.json({
      workerId: env.WORKER_ID,
      ...snap,
      dbPool,
      outboxPending,
      secondsSinceLastDemoBall,
      alerts,
    });
  });

  // Mounted module routers
  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchesRouter);
  app.use('/api/matches', predictionsRouter);
  app.use('/api/matches', chatRouter);
  app.use('/api/matches', aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
