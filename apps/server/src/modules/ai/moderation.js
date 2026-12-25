/**
 * Pluggable chat moderation adapter (PDF Section 7.5).
 *
 * AI/LLM moderation is intentionally deferred to a later phase.
 * Until then, this adapter enforces a lightweight deterministic keyword check
 * so the pre-persist 422 rejection and 503 outage paths stay fully wired and testable.
 * Replace or extend via `setModerationAdapter` when integrating an LLM provider.
 */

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

let activeAdapter = defaultBasicModerator;

export function setModerationAdapter(fn) {
  activeAdapter = typeof fn === 'function' ? fn : defaultBasicModerator;
}

export function resetModerationAdapter() {
  activeAdapter = defaultBasicModerator;
}

/**
 * Runs moderation before a chat message is persisted or broadcast.
 * Throws ModerationUnavailableError when the provider cannot be reached.
 */
export async function moderateChatMessage(text) {
  try {
    const result = await activeAdapter(text);
    if (!result || (result.decision !== 'allow' && result.decision !== 'block')) {
      throw new ModerationUnavailableError('Invalid moderation response');
    }
    return result;
  } catch (err) {
    if (err instanceof ModerationUnavailableError) throw err;
    throw new ModerationUnavailableError(err?.message || 'Moderation provider failed');
  }
}
