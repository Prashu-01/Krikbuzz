/**
 * Sequence helpers for subscribe-first reconnect (Step 4).
 * `since` / high-water checks are exclusive on the low side: seq > cursor.
 */

export function eventSequence(event) {
  if (!event || typeof event !== 'object') return null;
  if (Number.isInteger(event.seq)) return event.seq;
  if (Number.isInteger(event.ballSeq)) return event.ballSeq;
  return null;
}

export function parseEvent(raw) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Split events buffered during catch-up.
 * Events at or below the PostgreSQL high-water mark were already replayed
 * from the database and must be discarded. Later events (and unsequenced
 * events such as chat) are flushed in arrival order.
 */
export function partitionBufferedEvents(buffer, highWater) {
  const discard = [];
  const flush = [];
  for (const raw of buffer) {
    const seq = eventSequence(parseEvent(raw));
    if (seq !== null && seq <= highWater) discard.push(raw);
    else flush.push(raw);
  }
  return { discard, flush };
}
