import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env, CONVENTIONS } from './config/env.js';
import { createChildLogger } from './lib/logger.js';
import { checkDbHealth } from './lib/db.js';
import { checkRedisHealth } from './lib/redis.js';
import { notFoundHandler, errorHandler } from './lib/errors.js';
import { authRouter } from './modules/auth/index.js';
import { matchesRouter } from './modules/matches/index.js';
import { predictionsRouter } from './modules/predictions/index.js';
import { chatRouter } from './modules/chat/index.js';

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
    const healthy =
      (postgres.status === 'ok' || postgres.status === 'unconfigured') &&
      (redis.status === 'ok' || redis.status === 'unconfigured');

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      conventions: {
        numbering: CONVENTIONS.NUMBERING,
        demoMatchId: CONVENTIONS.DEMO_MATCH_ID,
      },
      services: {
        postgres,
        redis,
        ai: { status: env.AI_ENABLED ? 'enabled' : 'deferred' },
      },
    });
  });

  // Mounted module routers
  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchesRouter);
  app.use('/api/matches', predictionsRouter);
  app.use('/api/matches', chatRouter);

  // Future module routers (deferred AI phase):
  // app.use('/api/matches', aiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
