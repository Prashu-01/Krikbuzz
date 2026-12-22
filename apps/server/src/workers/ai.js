import { env } from '../config/env.js';
import { createChildLogger } from '../lib/logger.js';

const log = createChildLogger({ process: 'ai-worker' });

/**
 * AI commentary worker entrypoint (deferred per plan).
 */
log.info({ aiEnabled: env.AI_ENABLED }, 'AI worker entrypoint ready (deferred)');
