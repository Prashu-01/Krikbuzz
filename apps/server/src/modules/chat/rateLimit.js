import { CONVENTIONS } from '../../config/env.js';
import { getRedisClient } from '../../lib/redis.js';
import { AppError } from '../../lib/errors.js';

/**
 * Atomic fixed-window counter in Redis via Lua:
 * Increments the counter and sets the TTL on first hit so a key can never leak without expiry.
 * Returns { allowed, count, retryAfterSeconds }.
 */
const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return { current, pttl }
`;

export async function checkChatRateLimit(
  userId,
  {
    max = CONVENTIONS.CHAT_RATE_LIMIT_MAX,
    windowSeconds = CONVENTIONS.CHAT_RATE_LIMIT_WINDOW_SECONDS,
    keyPrefix = 'chat',
  } = {}
) {
  const key = `ratelimit:${keyPrefix}:${userId}`;
  const windowMs = windowSeconds * 1000;

  let client;
  try {
    client = await getRedisClient();
  } catch (err) {
    throw new AppError(
      503,
      'Chat rate limiter is temporarily unavailable',
      'RATE_LIMIT_UNAVAILABLE'
    );
  }

  let result;
  try {
    result = await client.eval(RATE_LIMIT_LUA, {
      keys: [key],
      arguments: [String(windowMs)],
    });
  } catch (err) {
    throw new AppError(
      503,
      'Chat rate limiter is temporarily unavailable',
      'RATE_LIMIT_UNAVAILABLE'
    );
  }

  const count = Number(result?.[0] ?? 0);
  const pttlMs = Math.max(0, Number(result?.[1] ?? windowMs));
  const retryAfterSeconds = Math.max(1, Math.ceil(pttlMs / 1000));

  return {
    allowed: count <= max,
    count,
    limit: max,
    remaining: Math.max(0, max - count),
    retryAfterSeconds,
  };
}
