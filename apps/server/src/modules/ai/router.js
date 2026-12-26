import express from 'express';
import { z } from 'zod';
import { query } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { env } from '../../config/env.js';
import { answerMatchQuestion } from './ask.js';
import { checkChatRateLimit } from '../chat/rateLimit.js';

export const aiRouter = express.Router();

const matchIdSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const askBodySchema = z.object({
  question: z.string().trim().min(1).max(1000),
});

aiRouter.post('/:id/ask', requireAuth, requireRole('fan'), async (req, res, next) => {
  try {
    const matchId = matchIdSchema.safeParse(req.params.id);
    if (!matchId.success) {
      throw new AppError(400, 'Invalid match ID', 'INVALID_MATCH_ID');
    }

    const body = askBodySchema.safeParse(req.body);
    if (!body.success) {
      throw new AppError(
        400,
        'Invalid question payload',
        'VALIDATION_ERROR',
        body.error.flatten().fieldErrors
      );
    }

    if (!env.AI_ENABLED) {
      throw new AppError(503, 'Ask the Match is currently disabled', 'AI_DISABLED');
    }
    const rateLimit = await checkChatRateLimit(req.user.id, { keyPrefix: 'ask' });
    res.setHeader('X-RateLimit-Limit', String(rateLimit.limit));
    res.setHeader('X-RateLimit-Remaining', String(rateLimit.remaining));
    if (!rateLimit.allowed) {
      res.setHeader('Retry-After', String(rateLimit.retryAfterSeconds));
      throw new AppError(
        429,
        'Too many Ask the Match requests. Please slow down.',
        'RATE_LIMITED',
        { retryAfterSeconds: rateLimit.retryAfterSeconds }
      );
    }

    const match = await query('SELECT 1 FROM matches WHERE id = $1', [matchId.data]);
    if (match.rowCount === 0) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const answer = await answerMatchQuestion(matchId.data, body.data.question);
    res.json({ answer });
  } catch (err) {
    if (err?.name === 'LlmProviderError') {
      return next(
        new AppError(503, 'AI answer service is temporarily unavailable', 'AI_UNAVAILABLE')
      );
    }
    return next(err);
  }
});
