import { useCallback, useEffect, useRef, useState } from 'react';
import { buildWsUrl } from './config.js';
import { api } from './api.js';

/**
 * Resilient real-time match stream hook (FR3 & FR8):
 * - Opens WebSocket with exclusive `since` cursor
 * - Tracks server `catchup` start/live phases
 * - Deduplicates deliveries by `${matchId}:${seq}`
 * - Detects sequence gaps and replays missing balls via REST before advancing
 * - Reconnects automatically with capped exponential backoff
 */
export function useMatchStream(
  matchId,
  { initialSince = 0, onBall, onChat, onLeaderboard, onCommentary } = {}
) {
  const [status, setStatus] = useState('connecting'); // connecting | catching-up | live | reconnecting | disconnected
  const [lastSeq, setLastSeq] = useState(initialSince);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const lastSeqRef = useRef(initialSince);
  const seenRef = useRef(new Set());
  const callbacksRef = useRef({ onBall, onChat, onLeaderboard, onCommentary });
  const gapFetchingRef = useRef(false);
  const wsRef = useRef(null);
  const retryTimerRef = useRef(null);
  const unmountedRef = useRef(false);
  const attemptRef = useRef(0);

  useEffect(() => {
    callbacksRef.current = { onBall, onChat, onLeaderboard, onCommentary };
  }, [onBall, onChat, onLeaderboard, onCommentary]);

  const syncCursor = useCallback((seq) => {
    if (Number.isInteger(seq) && seq > lastSeqRef.current) {
      lastSeqRef.current = seq;
      setLastSeq(seq);
    }
  }, []);

  const applyBall = useCallback(
    (ball) => {
      if (!ball || !Number.isInteger(ball.seq)) return;
      const key = `${ball.matchId || matchId}:${ball.seq}`;
      if (seenRef.current.has(key)) return;
      seenRef.current.add(key);
      syncCursor(ball.seq);
      callbacksRef.current.onBall?.(ball);
    },
    [matchId, syncCursor]
  );

  const fillGapFromApi = useCallback(async () => {
    if (gapFetchingRef.current || !matchId) return;
    gapFetchingRef.current = true;
    setStatus('catching-up');
    try {
      const data = await api.getBallsSince(matchId, lastSeqRef.current, 200);
      for (const ball of data.balls || []) {
        applyBall(ball);
      }
      if (!unmountedRef.current) {
        setStatus(wsRef.current?.readyState === WebSocket.OPEN ? 'live' : 'reconnecting');
      }
    } catch {
      // Next reconnect attempt will replay cleanly
    } finally {
      gapFetchingRef.current = false;
    }
  }, [matchId, applyBall]);

  const connect = useCallback(() => {
    if (unmountedRef.current || !matchId) return;
    clearTimeout(retryTimerRef.current);

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
    }

    setStatus(attemptRef.current > 0 ? 'reconnecting' : 'connecting');
    const ws = new WebSocket(buildWsUrl(matchId, lastSeqRef.current));
    wsRef.current = ws;

    ws.onopen = () => {
      if (unmountedRef.current) {
        ws.close();
        return;
      }
      attemptRef.current = 0;
      setReconnectAttempt(0);
    };

    ws.onmessage = (event) => {
      if (unmountedRef.current) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'catchup') {
        if (msg.phase === 'start') {
          setStatus(msg.highWater > msg.since ? 'catching-up' : 'live');
        } else if (msg.phase === 'live') {
          if (Number.isInteger(msg.lastSeq)) syncCursor(msg.lastSeq);
          setStatus('live');
        }
        return;
      }

      if (msg.type === 'ball' && Number.isInteger(msg.seq)) {
        const key = `${msg.matchId || matchId}:${msg.seq}`;
        if (seenRef.current.has(key)) return;

        // Detect live gap: fill missing range from PostgreSQL REST endpoint
        if (msg.seq > lastSeqRef.current + 1) {
          fillGapFromApi().then(() => applyBall(msg));
          return;
        }
        applyBall(msg);
        return;
      }

      if (msg.type === 'chat' && msg.message) {
        callbacksRef.current.onChat?.(msg.message);
        return;
      }

      if (msg.type === 'leaderboard') {
        callbacksRef.current.onLeaderboard?.(msg);
        return;
      }

      if (msg.type === 'commentary') {
        callbacksRef.current.onCommentary?.(msg);
      }
    };

    ws.onclose = () => {
      if (unmountedRef.current || wsRef.current !== ws) return;
      attemptRef.current += 1;
      setReconnectAttempt(attemptRef.current);
      setStatus('reconnecting');
      const delayMs = Math.min(1000 * 2 ** Math.min(attemptRef.current - 1, 3), 10_000);
      retryTimerRef.current = setTimeout(connect, delayMs);
    };

    ws.onerror = () => {
      // onclose handles reconnect backoff
    };
  }, [matchId, applyBall, fillGapFromApi, syncCursor]);

  useEffect(() => {
    unmountedRef.current = false;
    seenRef.current = new Set();
    lastSeqRef.current = initialSince;
    setLastSeq(initialSince);
    attemptRef.current = 0;
    setReconnectAttempt(0);

    connect();

    return () => {
      unmountedRef.current = true;
      clearTimeout(retryTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [matchId, initialSince, connect]);

  const reconnectNow = useCallback(() => {
    attemptRef.current = 0;
    setReconnectAttempt(0);
    connect();
  }, [connect]);

  return {
    status,
    lastSeq,
    reconnectAttempt,
    reconnectNow,
    seedSeenSeq: useCallback((seq) => {
      if (Number.isInteger(seq)) {
        seenRef.current.add(`${matchId}:${seq}`);
        syncCursor(seq);
      }
    }, [matchId, syncCursor]),
  };
}
