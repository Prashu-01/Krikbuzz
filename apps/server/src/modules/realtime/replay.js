/**
 * Sequence helpers for subscribe-first reconnect (Step 4).
 * `since` / high-water checks are exclusive on the low side: seq > cursor.
 */

export function eventSequence(event) {
  if (!event || typeof event !== 'object') return null;
  if (event.type === 'ball' && Number.isInteger(event.seq)) return event.seq;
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
 * Ball events at or below the PostgreSQL high-water mark were already replayed
 * from the database and must be discarded. Commentary references a ball with
 * `ballSeq`, but is asynchronous and is always flushed to connected clients.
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
