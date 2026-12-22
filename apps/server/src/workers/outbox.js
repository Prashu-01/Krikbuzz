import { env } from '../config/env.js';
import { createChildLogger } from '../lib/logger.js';

const log = createChildLogger({ process: 'outbox-worker' });

/**
 * Transactional Outbox Publisher worker (implemented in Step 3).
 * Publishes uncommitted-to-Redis outbox_events in strict per-match seq order.
 */
log.info(
  { pollIntervalMs: env.OUTBOX_POLL_INTERVAL_MS, batchSize: env.OUTBOX_BATCH_SIZE },
  'Outbox worker entrypoint ready (implementation starts in Step 3)'
);
