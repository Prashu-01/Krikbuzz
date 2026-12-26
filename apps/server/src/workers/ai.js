import { env } from '../config/env.js';
import { closePool, getPool, isDbConfigured, query, withTransaction } from '../lib/db.js';
import { createChildLogger } from '../lib/logger.js';
import { generateBallCommentary, isLlmConfigured } from '../modules/ai/llm.js';

const log = createChildLogger({ process: 'ai-worker' });
const AI_LOCK_KEY = 'krikbuzz:ai-commentary';
const POLL_INTERVAL_MS = 1000;
const PENDING_STALE_SECONDS = 90;

export async function processNextCommentary() {
  const { rows } = await query(
    `SELECT e.match_id, e.seq, e.payload
     FROM outbox_events e
     LEFT JOIN commentaries c ON c.match_id = e.match_id AND c.ball_seq = e.seq
     WHERE e.event_type = 'ball'
       AND e.published_at IS NOT NULL
       AND (
         c.match_id IS NULL
         OR (c.status = 'failed' AND c.next_attempt_at <= NOW())
         OR (c.status = 'pending'
             AND c.updated_at <= NOW() - ($1::int * INTERVAL '1 second'))
       )
     ORDER BY e.id ASC
     LIMIT 1`,
    [PENDING_STALE_SECONDS]
  );
  const job = rows[0];
  if (!job) return false;

  const ballEvent = typeof job.payload === 'string' ? JSON.parse(job.payload) : job.payload;
  const commentaryId = `commentary_${job.match_id}_${job.seq}`;
  await query(
    `INSERT INTO commentaries (id, match_id, ball_seq, status, updated_at)
     VALUES ($1, $2, $3, 'pending', NOW())
     ON CONFLICT (match_id, ball_seq)
     DO UPDATE SET status = 'pending', updated_at = NOW()`,
    [commentaryId, job.match_id, job.seq]
  );

  let text;
  try {
    text = await generateBallCommentary(ballEvent);
  } catch (err) {
    await query(
      `UPDATE commentaries
       SET status = 'failed',
           attempts = attempts + 1,
           last_error = $3,
           next_attempt_at = NOW() +
             (LEAST(300, POWER(2, LEAST(attempts, 8))) * INTERVAL '1 second'),
           updated_at = NOW()
       WHERE match_id = $1 AND ball_seq = $2`,
      [job.match_id, job.seq, err.message]
    );
    log.warn(
      { matchId: job.match_id, seq: job.seq, err: err.message },
      'AI commentary failed; retry scheduled'
    );
    return true;
  }

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE commentaries
       SET text = $3, status = 'ready', last_error = NULL, updated_at = NOW()
       WHERE match_id = $1 AND ball_seq = $2`,
      [job.match_id, job.seq, text]
    );
    const event = {
      type: 'commentary',
      matchId: job.match_id,
      ballSeq: job.seq,
      text,
    };
    await client.query(
      `INSERT INTO outbox_events (match_id, seq, event_type, payload)
       VALUES ($1, $2, 'commentary', $3::jsonb)`,
      [job.match_id, job.seq, JSON.stringify(event)]
    );
  });

  log.info({ matchId: job.match_id, seq: job.seq }, 'AI commentary generated');
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function start() {
  if (!env.AI_ENABLED) {
    log.info('AI worker is disabled; set AI_ENABLED=true to start commentary processing');
    return;
  }
  if (!isDbConfigured()) {
    throw new Error('DATABASE_URL must be configured to run the AI worker');
  }
  if (!isLlmConfigured()) {
    throw new Error('Configure LLM_PROVIDER=gemini, LLM_API_KEY, and LLM_MODEL to run the AI worker');
  }

  const lockClient = await getPool().connect();
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    const lockResult = await lockClient.query(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
      [AI_LOCK_KEY]
    );
    if (!lockResult.rows[0]?.acquired) {
      log.info('Another AI worker holds the commentary lock; exiting');
      return;
    }

    log.info(
      { provider: env.LLM_PROVIDER, model: env.LLM_MODEL },
      'AI commentary worker started'
    );
    while (!stopping) {
      try {
        const processed = await processNextCommentary();
        if (!processed) await sleep(POLL_INTERVAL_MS);
      } catch (err) {
        log.error({ err: err.message }, 'AI commentary poll failed');
        await sleep(Math.min(POLL_INTERVAL_MS * 5, 5000));
      }
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    try {
      await lockClient.query('SELECT pg_advisory_unlock(hashtext($1))', [AI_LOCK_KEY]);
    } finally {
      lockClient.release();
      await closePool();
    }
  }
}

start().catch(async (err) => {
  log.error({ err: err.message }, 'AI worker failed to start');
  await closePool();
  process.exitCode = 1;
});
