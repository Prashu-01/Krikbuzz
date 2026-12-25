import { query, getPool } from '../../lib/db.js';
import { getRedisPublisher, matchChannel } from '../../lib/redis.js';
import { createChildLogger } from '../../lib/logger.js';
import { metrics } from '../../lib/metrics.js';

const log = createChildLogger({ module: 'outbox-publisher' });

export const OUTBOX_LOCK_KEY = 'krikbuzz:outbox-publisher';

/**
 * Fetches unpublished outbox_events and publishes them to Redis Pub/Sub
 * in strict per-match sequence order.
 *
 * - Marks `published_at` ONLY after Redis publish succeeds (at-least-once delivery).
 * - Stops processing remaining events for a match if an earlier event fails so
 *   sequence ordering is never broken within that match.
 */
export async function publishPendingEvents({ batchSize = 50, matchId = null } = {}) {
  const params = [];
  let whereClause = 'WHERE published_at IS NULL';
  if (matchId) {
    params.push(matchId);
    whereClause += ` AND match_id = $${params.length}`;
  }
  params.push(batchSize);

  const { rows } = await query(
    `SELECT id, match_id, seq, event_type, payload, attempts, created_at
     FROM outbox_events
     ${whereClause}
     ORDER BY id ASC
     LIMIT $${params.length}`,
    params
  );

  if (rows.length === 0) {
    return { scanned: 0, published: 0, failed: 0 };
  }

  // Group by match_id so we preserve strict order per match while still allowing
  // other matches to proceed if one match hits a transient error.
  const byMatch = new Map();
  for (const row of rows) {
    if (!byMatch.has(row.match_id)) byMatch.set(row.match_id, []);
    byMatch.get(row.match_id).push(row);
  }

  let publisher;
  try {
    publisher = await getRedisPublisher();
  } catch (err) {
    log.error({ err: err.message, pending: rows.length }, 'Redis publisher unavailable');
    return { scanned: rows.length, published: 0, failed: rows.length };
  }

  let published = 0;
  let failed = 0;

  for (const [mId, events] of byMatch.entries()) {
    const channel = matchChannel(mId);

    for (const event of events) {
      const start = Date.now();
      const message =
        typeof event.payload === 'string' ? event.payload : JSON.stringify(event.payload);

      try {
        const subscriberCount = await publisher.publish(channel, message);
        await query(
          `UPDATE outbox_events
           SET published_at = NOW(), attempts = attempts + 1, last_error = NULL
           WHERE id = $1`,
          [event.id]
        );

        published += 1;
        const publishMs = Date.now() - start;
        const outboxLagMs = Date.now() - new Date(event.created_at).getTime();
        metrics.recordOutboxPublish({ publishMs, outboxLagMs });

        log.info(
          {
            matchId: mId,
            seq: event.seq,
            eventId: String(event.id),
            eventType: event.event_type,
            channel,
            subscribers: subscriberCount,
            publishMs,
            outboxLagMs,
          },
          'Published outbox event to Redis'
        );
      } catch (err) {
        failed += 1;
        metrics.inc('outboxFailedTotal');
        const errMsg = err?.message || String(err);

        await query(
          `UPDATE outbox_events
           SET attempts = attempts + 1, last_error = $2
           WHERE id = $1`,
          [event.id, errMsg]
        ).catch((updateErr) => {
          log.warn({ err: updateErr.message, eventId: String(event.id) }, 'Failed to record outbox error');
        });

        log.error(
          {
            matchId: mId,
            seq: event.seq,
            eventId: String(event.id),
            err: errMsg,
            attempts: event.attempts + 1,
          },
          'Outbox publish failed; halting this match batch to preserve order'
        );
        break;
      }
    }
  }

  return { scanned: rows.length, published, failed };
}

/**
 * Acquires the single-publisher advisory lock on a dedicated DB client.
 */
export async function tryAcquireOutboxLock(lockKey = OUTBOX_LOCK_KEY) {
  const client = await getPool().connect();
  try {
    const res = await client.query(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
      [lockKey]
    );
    if (res.rows[0]?.acquired) {
      return client;
    }
    client.release();
    return null;
  } catch (err) {
    client.release();
    throw err;
  }
}

export async function releaseOutboxLock(client, lockKey = OUTBOX_LOCK_KEY) {
  if (!client) return;
  try {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', [lockKey]);
  } catch (err) {
    log.warn({ err: err.message }, 'Error releasing outbox advisory lock');
  } finally {
    client.release();
  }
}
