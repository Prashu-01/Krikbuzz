import { env } from '../config/env.js';
import { createChildLogger } from '../lib/logger.js';

const log = createChildLogger({ process: 'simulator-worker', matchId: env.SIMULATOR_MATCH_ID });

/**
 * Dedicated Demo Match Simulator worker (implemented in Step 2).
 * Runs independently of API/WS instances, guarded by a PostgreSQL advisory lock.
 */
log.info(
  { intervalMs: env.SIMULATOR_INTERVAL_MS },
  'Simulator worker entrypoint ready (implementation starts in Step 2)'
);
