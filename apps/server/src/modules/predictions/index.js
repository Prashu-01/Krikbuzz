import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { scoreCompletedOver } from './scoring.js';

export const predictionsRouter = express.Router();

const matchIdSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const predictionBodySchema = z.object({
  innings: z.number().int().positive(),
  over: z.number().int().positive(),
  bucket: z.enum(['0-5', '6-10', '11+']),
});
const predictionQuerySchema = z.object({
  innings: z.coerce.number().int().positive(),
  over: z.coerce.number().int().positive(),
});

function validateMatchId(rawId) {
  const parsed = matchIdSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new AppError(400, 'Invalid match ID', 'INVALID_MATCH_ID');
  }
  return parsed.data;
}

function formatPrediction(row) {
  if (!row) return null;
  return {
    innings: row.innings,
    over: row.over,
    bucket: row.bucket,
    points: row.points,
    status: row.status,
    scoredAt: row.scored_at,
  };
}

predictionsRouter.post(
  '/:id/predictions',
  requireAuth,
  requireRole('fan'),
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(req.params.id);
      const parsed = predictionBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'Invalid prediction payload',
          'VALIDATION_ERROR',
          parsed.error.flatten().fieldErrors
        );
      }

      const { innings, over, bucket } = parsed.data;
      let prediction;
      try {
        prediction = await withTransaction(async (client) => {
          const stateResult = await client.query(
            `SELECT innings_number, current_over
             FROM match_state
             WHERE match_id = $1
             FOR UPDATE`,
            [matchId]
          );
          if (stateResult.rowCount === 0) {
            throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
          }

          const state = stateResult.rows[0];
          if (innings !== state.innings_number || over !== state.current_over) {
            throw new AppError(
              409,
              'Predictions are only open for the current over',
              'PREDICTION_LOCKED'
            );
          }

          const startedResult = await client.query(
            `SELECT 1
             FROM balls
             WHERE match_id = $1 AND innings_number = $2 AND over_number = $3
             LIMIT 1`,
            [matchId, innings, over]
          );
          if (startedResult.rowCount > 0) {
            throw new AppError(409, 'Predictions for this over are locked', 'PREDICTION_LOCKED');
          }

          const { rows } = await client.query(
            `INSERT INTO predictions (id, user_id, match_id, innings, over, bucket)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING innings, over, bucket, points, status, scored_at`,
            [`prediction_${crypto.randomUUID()}`, req.user.id, matchId, innings, over, bucket]
          );
          return formatPrediction(rows[0]);
        });
      } catch (err) {
        if (err?.code === '23505') {
          throw new AppError(
            409,
            'A prediction already exists for this over',
            'DUPLICATE_PREDICTION'
          );
        }
        throw err;
      }

      res.status(201).json({ prediction });
    } catch (err) {
      next(err);
    }
  }
);

predictionsRouter.get(
  '/:id/predictions/me',
  requireAuth,
  requireRole('fan'),
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(req.params.id);
      const parsed = predictionQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          400,
          'Invalid query parameters',
          'VALIDATION_ERROR',
          parsed.error.flatten().fieldErrors
        );
      }

      const { rows } = await query(
        `SELECT innings, over, bucket, points, status, scored_at
         FROM predictions
         WHERE user_id = $1 AND match_id = $2 AND innings = $3 AND over = $4`,
        [req.user.id, matchId, parsed.data.innings, parsed.data.over]
      );
      res.json({ prediction: formatPrediction(rows[0]) });
    } catch (err) {
      next(err);
    }
  }
);

predictionsRouter.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const matchId = validateMatchId(req.params.id);
    const { rows: matchRows } = await query('SELECT 1 FROM matches WHERE id = $1', [matchId]);
    if (matchRows.length === 0) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }
    const { rows } = await query(
      `SELECT
         u.id AS "userId",
         u.name,
         COALESCE(SUM(p.points), 0)::int AS points,
         COUNT(*) FILTER (WHERE p.status = 'scored')::int AS "scoredPredictions",
         COUNT(*)::int AS "totalPredictions"
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY points DESC, u.name ASC, u.id ASC`,
      [matchId]
    );
    res.json({ leaderboard: rows });
  } catch (err) {
    next(err);
  }
});

export const moduleName = 'predictions';
