/**
 * Per-match delivery cursor. `lastApplied` is the last ball seq applied
 * for this match, which is also the `since` cursor used on reconnect.
 */
export function createSeqTracker(initialSince = 0) {
  let lastApplied = Number.isInteger(initialSince) && initialSince >= 0 ? initialSince : 0;

  return {
    get lastApplied() {
      return lastApplied;
    },

    /**
     * Observe one ball sequence number.
     * - apply: this is the next expected seq; cursor advances
     * - duplicate: seq was already applied
     * - gap: seq jumped ahead; cursor stays put so the caller can catch up
     */
    observe(seq) {
      if (!Number.isInteger(seq) || seq < 1) {
        return { action: 'ignore' };
      }
      if (seq <= lastApplied) {
        return { action: 'duplicate', seq };
      }
      if (seq > lastApplied + 1) {
        return { action: 'gap', expected: lastApplied + 1, got: seq };
      }
      lastApplied = seq;
      return { action: 'apply', seq };
    },

    /** Move the cursor forward after a trusted contiguous replay. Never moves backward. */
    appliedThrough(seq) {
      if (Number.isInteger(seq) && seq > lastApplied) {
        lastApplied = seq;
      }
      return lastApplied;
    },
  };
}
