import express from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { listMatches, getMatchById, getBallsSince } from './repository.js';

export const matchesRouter = express.Router();

const matchIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format');

const ballsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

function validateMatchId(rawId) {
  const parsed = matchIdSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new AppError(400, 'Invalid match ID', 'INVALID_MATCH_ID');
  }
  return parsed.data;
}

// GET /api/matches — Public
matchesRouter.get('/', async (_req, res, next) => {
  try {
    const matches = await listMatches();
    res.json({ matches });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id — Public
matchesRouter.get('/:id', async (req, res, next) => {
  try {
    const matchId = validateMatchId(req.params.id);
    const match = await getMatchById(matchId);
    if (!match) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }
    res.json(match);
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/balls?since=100 — Public (exclusive cursor: seq > since)
matchesRouter.get('/:id/balls', async (req, res, next) => {
  try {
    const matchId = validateMatchId(req.params.id);
    const parsedQuery = ballsQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      throw new AppError(
        400,
        'Invalid query parameters',
        'VALIDATION_ERROR',
        parsedQuery.error.flatten().fieldErrors
      );
    }

    const match = await getMatchById(matchId);
    if (!match) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const { since, limit } = parsedQuery.data;
    const balls = await getBallsSince(matchId, since, limit);
    res.json({ balls });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/simulate — Admin only (engine wired in Step 2)
matchesRouter.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, _res, next) => {
  try {
    const matchId = validateMatchId(req.params.id);
    const match = await getMatchById(matchId);
    if (!match) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }
    throw new AppError(501, 'Manual simulation engine will be enabled in Step 2', 'SIMULATOR_NOT_READY');
  } catch (err) {
    next(err);
  }
});
