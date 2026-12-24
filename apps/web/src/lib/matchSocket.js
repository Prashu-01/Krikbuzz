import { createSeqTracker } from './seqTracker.js';

const MAX_BACKOFF_MS = 10_000;

function attach(socket, eventName, handler) {
  if (typeof socket.on === 'function') {
    socket.on(eventName, handler);
    return;
  }
  socket.addEventListener(eventName, handler);
}

function payloadText(data) {
  if (typeof data === 'string') return data;
  if (data?.data != null && typeof data.data !== 'object') return String(data.data);
  if (typeof data?.data === 'string') return data.data;
  return data?.toString?.() ?? '';
}

/**
 * WebSocket client for one match.
 * Tracks the last applied ball seq, drops duplicates, and reconnects with
 * that cursor when the socket drops or a sequence gap arrives.
 *
 * Status values: connecting | catching-up | live | reconnecting | closed
 */
export function connectMatchStream({
  url,
  matchId,
  since = 0,
  onEvent,
  onStatus,
  WebSocketImpl = globalThis.WebSocket,
} = {}) {
  if (!url || !matchId) {
    throw new Error('connectMatchStream requires url and matchId');
  }

  const tracker = createSeqTracker(since);
  let socket = null;
  let attempt = 0;
  let closedByUser = false;
  let reconnectTimer = null;

  function emitStatus(status) {
    onStatus?.({ status, matchId, lastSeq: tracker.lastApplied });
  }

  function scheduleReconnect() {
    if (closedByUser) return;
    const delay = Math.min(500 * 2 ** attempt, MAX_BACKOFF_MS);
    attempt += 1;
    emitStatus('reconnecting');
    reconnectTimer = setTimeout(open, delay);
  }

  function handleMessage(raw) {
    let event;
    try {
      event = JSON.parse(payloadText(raw));
    } catch {
      return;
    }

    if (event?.type === 'catchup') {
      if (event.phase === 'live') {
        attempt = 0;
        emitStatus('live');
      } else {
        emitStatus('catching-up');
      }
      return;
    }

    if (event?.type === 'ball' && Number.isInteger(event.seq)) {
      const decision = tracker.observe(event.seq);
      if (decision.action === 'duplicate' || decision.action === 'ignore') return;
      if (decision.action === 'gap') {
        socket?.close(4000, 'sequence gap');
        return;
      }
    }

    onEvent?.(event);
  }

  function open() {
    if (closedByUser) return;
    emitStatus(attempt === 0 ? 'connecting' : 'reconnecting');
    const wsUrl = `${url}${url.includes('?') ? '&' : '?'}matchId=${encodeURIComponent(matchId)}&since=${tracker.lastApplied}`;
    socket = new WebSocketImpl(wsUrl);

    attach(socket, 'open', () => {
      emitStatus('catching-up');
    });
    attach(socket, 'message', (data) => {
      handleMessage(data);
    });
    attach(socket, 'close', () => {
      socket = null;
      if (!closedByUser) scheduleReconnect();
    });
    attach(socket, 'error', () => {
      // close follows error on typical WebSocket implementations
    });
  }

  open();

  return {
    getLastSeq() {
      return tracker.lastApplied;
    },
    close() {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      emitStatus('closed');
      socket?.close(1000, 'client closed');
      socket = null;
    },
  };
}
