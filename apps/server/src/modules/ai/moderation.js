/**
 * Chat moderation adapter (PDF Section 7.5).
 */
import { env } from '../../config/env.js';
import { createChildLogger } from '../../lib/logger.js';
import { moderateTextWithLlm } from './llm.js';

const log = createChildLogger({ module: 'chat-moderation' });

export class ModerationUnavailableError extends Error {
  constructor(message = 'Moderation service is temporarily unavailable') {
    super(message);
    this.name = 'ModerationUnavailableError';
  }
}

const BASIC_BLOCKED_PATTERNS = [
  /\b(idiot|moron|stupid|dumbass|scumbag|loser)\b/i,
  /\b(kill\s+yourself|kys|die\s+you)\b/i,
  /\b(fuck|fucking|shit|bastard|bitch|asshole|cunt)\b/i,
];

function defaultBasicModerator(text) {
  const mode = (process.env.CHAT_MODERATION_MODE || 'basic').toLowerCase();
  if (mode === 'unavailable') {
    throw new ModerationUnavailableError('Moderation provider unavailable (configured mode)');
  }

  for (const pattern of BASIC_BLOCKED_PATTERNS) {
    if (pattern.test(text)) {
      return { decision: 'block', reason: 'Message violates community guidelines' };
    }
  }
  return { decision: 'allow' };
}

let activeAdapter = null;

export function setModerationAdapter(fn) {
  activeAdapter = typeof fn === 'function' ? fn : null;
}

export function resetModerationAdapter() {
  activeAdapter = null;
}

/**
 * Runs moderation before a chat message is persisted or broadcast.
 * Throws ModerationUnavailableError when the provider cannot be reached.
 */
export async function moderateChatMessage(text) {
  try {
    let result;
    if (activeAdapter) {
      result = await activeAdapter(text);
    } else if (env.AI_ENABLED) {
      try {
        result = await moderateTextWithLlm(text);
      } catch (err) {
        log.warn(
          { err: err.message },
          'LLM moderation unavailable; falling back to basic moderation'
        );
        result = defaultBasicModerator(text);
      }
    } else {
      result = defaultBasicModerator(text);
    }

    if (!result || (result.decision !== 'allow' && result.decision !== 'block')) {
      throw new ModerationUnavailableError('Invalid moderation response');
    }
    return result;
  } catch (err) {
    if (err instanceof ModerationUnavailableError) throw err;
    throw new ModerationUnavailableError('Moderation provider failed');
  }
}
