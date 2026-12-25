import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import {
  moderateChatMessage,
  ModerationUnavailableError,
} from '../ai/moderation.js';
import { checkChatRateLimit } from './rateLimit.js';

export const chatRouter = express.Router();

const matchIdSchema = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const messageBodySchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(500, 'Message is too long'),
});
const historyQuerySchema = z.object({
  before: z.string().trim().max(128).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

function validateMatchId(rawId) {
  const parsed = matchIdSchema.safeParse(rawId);
  if (!parsed.success) {
    throw new AppError(400, 'Invalid match ID', 'INVALID_MATCH_ID');
  }
  return parsed.data;
}

function formatMessage(row) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    text: row.text,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

// POST /api/matches/:id/chat — Fan only
// Pipeline: Auth -> Validate -> Redis rate limit (5/10s -> 429) -> Moderation (422 / 503) -> Persist + Outbox
chatRouter.post(
  '/:id/chat',
  requireAuth,
  requireRole('fan'),
  async (req, res, next) => {
    try {
      const matchId = validateMatchId(req.params.id);
      const parsed = messageBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          'Invalid chat message payload',
          'VALIDATION_ERROR',
          parsed.error.flatten().fieldErrors
        );
      }

      // Ensure match exists before consuming rate limit or calling moderation
      const matchCheck = await query('SELECT 1 FROM matches WHERE id = $1', [matchId]);
      if (matchCheck.rowCount === 0) {
        throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
      }

      // 1. Redis rate limit: 5 messages per user per 10 seconds -> HTTP 429
      const rl = await checkChatRateLimit(req.user.id);
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        throw new AppError(
          429,
          'Too many chat messages. Please slow down.',
          'RATE_LIMITED',
          { retryAfterSeconds: rl.retryAfterSeconds }
        );
      }

      // 2. Moderation BEFORE storage and broadcast
      let moderation;
      try {
        moderation = await moderateChatMessage(parsed.data.text);
      } catch (err) {
        if (err instanceof ModerationUnavailableError) {
          throw new AppError(
            503,
            'Chat moderation service is temporarily unavailable',
            'MODERATION_UNAVAILABLE'
          );
        }
        throw err;
      }

      if (moderation.decision === 'block') {
        throw new AppError(
          422,
          moderation.reason || 'Message rejected by moderation',
          'MODERATION_REJECTED'
        );
      }

      // 3. Persist message and outbox event atomically
      const id = `chat_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const message = await withTransaction(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO chat_messages (id, user_id, match_id, text)
           VALUES ($1, $2, $3, $4)
           RETURNING id, user_id, text, created_at`,
          [id, req.user.id, matchId, parsed.data.text]
        );
        const formatted = formatMessage({ ...rows[0], name: req.user.name });

        // WebSocket contract (PDF p.7): { type: "chat", matchId, message }
        const chatEvent = {
          type: 'chat',
          matchId,
          message: {
            id: formatted.id,
            userId: formatted.userId,
            name: formatted.name,
            text: formatted.text,
            createdAt: formatted.createdAt,
          },
        };

        await client.query(
          `INSERT INTO outbox_events (match_id, seq, event_type, payload)
           VALUES ($1, NULL, 'chat', $2::jsonb)`,
          [matchId, JSON.stringify(chatEvent)]
        );

        return formatted;
      });

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/matches/:id/chat?before=&limit=50 — Public cursor-paginated history
// Supports `before` as either a message ID (`chat_...`) or an ISO timestamp.
// Returns messages in ascending chronological order for display + `nextCursor` for loading older ones.
chatRouter.get('/:id/chat', async (req, res, next) => {
  try {
    const matchId = validateMatchId(req.params.id);
    const parsedQuery = historyQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      throw new AppError(
        400,
        'Invalid query parameters',
        'VALIDATION_ERROR',
        parsedQuery.error.flatten().fieldErrors
      );
    }

    const matchCheck = await query('SELECT 1 FROM matches WHERE id = $1', [matchId]);
    if (matchCheck.rowCount === 0) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    const { before, limit } = parsedQuery.data;
    let rows;

    if (!before) {
      ({ rows } = await query(
        `SELECT cm.id, cm.user_id, u.name, cm.text, cm.created_at
         FROM chat_messages cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.match_id = $1
         ORDER BY cm.created_at DESC, cm.id DESC
         LIMIT $2`,
        [matchId, limit + 1]
      ));
    } else if (before.startsWith('chat_')) {
      const anchor = await query(
        `SELECT created_at, id
         FROM chat_messages
         WHERE match_id = $1 AND id = $2`,
        [matchId, before]
      );
      if (anchor.rowCount === 0) {
        throw new AppError(400, 'Invalid chat cursor', 'INVALID_CURSOR');
      }
      ({ rows } = await query(
        `SELECT cm.id, cm.user_id, u.name, cm.text, cm.created_at
         FROM chat_messages cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.match_id = $1
           AND (cm.created_at, cm.id) < ($2, $3)
         ORDER BY cm.created_at DESC, cm.id DESC
         LIMIT $4`,
        [matchId, anchor.rows[0].created_at, anchor.rows[0].id, limit + 1]
      ));
    } else {
      const parsedDate = new Date(before);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new AppError(400, 'Invalid before cursor', 'INVALID_CURSOR');
      }
      ({ rows } = await query(
        `SELECT cm.id, cm.user_id, u.name, cm.text, cm.created_at
         FROM chat_messages cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.match_id = $1 AND cm.created_at < $2
         ORDER BY cm.created_at DESC, cm.id DESC
         LIMIT $3`,
        [matchId, parsedDate.toISOString(), limit + 1]
      ));
    }

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    // Return oldest -> newest for natural chat rendering
    const messages = pageRows.reverse().map(formatMessage);
    const nextCursor = hasMore && messages.length > 0 ? messages[0].id : null;

    res.json({ messages, nextCursor });
  } catch (err) {
    next(err);
  }
});
