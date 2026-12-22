import { env } from '../config/env.js';
import { createChildLogger } from '../lib/logger.js';

const log = createChildLogger({ process: 'ws-hub' });

/**
 * WebSocket hub entrypoint (implemented in Steps 3 & 4).
 * Endpoint contract: ws://localhost:<WS_PORT>/ws?matchId=demo&since=100
 */
log.info({ wsPort: env.WS_PORT }, 'WebSocket hub entrypoint ready (implementation starts in Step 3)');
