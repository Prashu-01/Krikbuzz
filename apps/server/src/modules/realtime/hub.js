import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createRedisClient, matchChannel } from '../../lib/redis.js';
import { createChildLogger } from '../../lib/logger.js';
import { metrics as processMetrics } from '../../lib/metrics.js';
import { getMatchById, getReplayBallEvents } from '../matches/repository.js';
import { partitionBufferedEvents } from './replay.js';

const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * Creates a standalone WebSocket Hub server backed by Redis Pub/Sub.
 * Endpoint contract: ws://localhost:<port>/ws?matchId=demo&since=0
 *
 * Subscribe-first reconnect:
 *   buffer live Redis events, replay balls (since, H] from PostgreSQL,
 *   discard buffered seq <= H, flush seq > H, then fill any later seq gap from PostgreSQL.
 */
export async function createWebSocketHub({
  port = 4001,
  workerId = 'ws-1',
  heartbeatMs = HEARTBEAT_INTERVAL_MS,
} = {}) {
  const log = createChildLogger({ module: 'ws-hub', workerId });

  /** @type {Map<string, Set<WebSocket>>} */
  const rooms = new Map();
  /** @type {Set<string>} */
  const subscribedMatches = new Set();
  /** @type {Map<string, Promise<void>>} */
  const pendingSubscribes = new Map();

  let subscriber = null;
  let metrics = {
    eventsReceived: 0,
    eventsSent: 0,
    connectionsTotal: 0,
    replays: 0,
    gapFills: 0,
    sequenceGaps: 0,
  };

  function safeSend(socket, payload) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(payload);
      return true;
    }
    return false;
  }

  function sendJson(socket, event) {
    if (safeSend(socket, JSON.stringify(event))) {
      metrics.eventsSent += 1;
      return true;
    }
    return false;
  }

  function enqueueDelivery(socket, task) {
    const run = typeof task === 'function' ? task : () => deliverLive(socket, task);
    socket.deliveryChain = (socket.deliveryChain || Promise.resolve()).then(run).catch((err) => {
      log.error(
        { connId: socket.connId, matchId: socket.matchId, err: err.message },
        'WebSocket delivery failed'
      );
    });
    return socket.deliveryChain;
  }

  async function fillGap(socket, untilInclusive) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const missing = await getReplayBallEvents(socket.matchId, socket.lastAppliedSeq, untilInclusive);
      metrics.replays += missing.length;
      processMetrics.inc('wsReplaysTotal', missing.length);
      for (const ballEvent of missing) {
        if (socket.readyState !== WebSocket.OPEN) return false;
        if (ballEvent.seq <= socket.lastAppliedSeq) continue;
        if (ballEvent.seq !== socket.lastAppliedSeq + 1) return false;
        sendJson(socket, ballEvent);
        socket.lastAppliedSeq = ballEvent.seq;
      }
      if (socket.lastAppliedSeq >= untilInclusive) return true;
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
    return socket.lastAppliedSeq >= untilInclusive;
  }

  async function deliverLive(socket, rawMessage) {
    if (socket.readyState !== WebSocket.OPEN) return;

    let event = null;
    try {
      event = JSON.parse(rawMessage);
    } catch {
      safeSend(socket, rawMessage);
      return;
    }

    if (event?.type !== 'ball' || !Number.isInteger(event.seq)) {
      if (safeSend(socket, rawMessage)) metrics.eventsSent += 1;
      return;
    }

    if (event.seq <= socket.lastAppliedSeq) return;

    if (event.seq > socket.lastAppliedSeq + 1) {
      metrics.gapFills += 1;
      processMetrics.inc('wsGapFillsTotal');
      log.warn(
        {
          connId: socket.connId,
          matchId: socket.matchId,
          expected: socket.lastAppliedSeq + 1,
          seq: event.seq,
        },
        'Sequence gap detected; loading missing balls from PostgreSQL'
      );
      const filled = await fillGap(socket, event.seq - 1);
      if (!filled || socket.readyState !== WebSocket.OPEN) {
        socket.close(4008, 'Sequence gap');
        return;
      }
    }

    if (event.seq !== socket.lastAppliedSeq + 1) {
      metrics.sequenceGaps += 1;
      processMetrics.inc('wsSequenceGapsTotal');
      log.error(
        {
          connId: socket.connId,
          matchId: socket.matchId,
          expected: socket.lastAppliedSeq + 1,
          seq: event.seq,
        },
        'Sequence gap remained after PostgreSQL replay'
      );
      socket.close(4008, 'Sequence gap');
      return;
    }

    if (safeSend(socket, rawMessage)) metrics.eventsSent += 1;
    socket.lastAppliedSeq = event.seq;
  }

  function broadcastToMatch(matchId, rawMessage) {
    metrics.eventsReceived += 1;
    const clients = rooms.get(matchId);
    if (!clients || clients.size === 0) return;

    let parsed = null;
    try {
      parsed = JSON.parse(rawMessage);
    } catch {
      parsed = null;
    }

    let sent = 0;
    let buffered = 0;
    for (const socket of clients) {
      if (socket.phase === 'catchup') {
        socket.buffer.push(rawMessage);
        buffered += 1;
        continue;
      }
      enqueueDelivery(socket, rawMessage);
      sent += 1;
    }

    log.info(
      {
        matchId,
        seq: parsed?.seq ?? null,
        eventType: parsed?.type ?? 'unknown',
        recipients: sent,
        buffered,
      },
      'Routed event to local WebSocket subscribers'
    );
  }

  async function ensureRedisSubscriber() {
    if (subscriber) return subscriber;
    const client = createRedisClient(`ws-sub-${workerId}`);
    await client.connect();
    subscriber = client;
    return subscriber;
  }

  async function subscribeMatchChannel(matchId) {
    if (subscribedMatches.has(matchId)) return;
    if (pendingSubscribes.has(matchId)) {
      return pendingSubscribes.get(matchId);
    }

    const task = (async () => {
      const sub = await ensureRedisSubscriber();
      const channel = matchChannel(matchId);
      await sub.subscribe(channel, (message) => {
        broadcastToMatch(matchId, message);
      });
      subscribedMatches.add(matchId);
      log.info({ matchId, channel }, 'Subscribed to Redis match channel');
    })().finally(() => {
      pendingSubscribes.delete(matchId);
    });

    pendingSubscribes.set(matchId, task);
    return task;
  }

  async function unsubscribeMatchChannelIfEmpty(matchId) {
    const clients = rooms.get(matchId);
    if (clients && clients.size > 0) return;
    rooms.delete(matchId);

    if (!subscriber || !subscribedMatches.has(matchId)) return;
    subscribedMatches.delete(matchId);
    const channel = matchChannel(matchId);
    try {
      await subscriber.unsubscribe(channel);
      log.info({ matchId, channel }, 'Unsubscribed from empty Redis match channel');
    } catch (err) {
      log.warn({ matchId, err: err.message }, 'Error unsubscribing from Redis match channel');
    }
  }

  function addSocketToRoom(matchId, socket) {
    if (!rooms.has(matchId)) {
      rooms.set(matchId, new Set());
    }
    rooms.get(matchId).add(socket);
  }

  function removeSocketFromRoom(matchId, socket) {
    const clients = rooms.get(matchId);
    if (!clients) return;
    clients.delete(socket);
    if (clients.size === 0) {
      unsubscribeMatchChannelIfEmpty(matchId);
    }
  }

  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/api/health' || req.url === '/metrics') {
      const byMatch = {};
      for (const [mId, clients] of rooms.entries()) {
        byMatch[mId] = clients.size;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          workerId,
          connectedClients: wss.clients.size,
          rooms: byMatch,
          metrics,
        })
      );
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (socket, req) => {
    const connId = crypto.randomUUID().slice(0, 8);
    socket.connId = connId;
    socket.isAlive = true;
    metrics.connectionsTotal += 1;

    socket.on('pong', () => {
      socket.isAlive = true;
    });

    let url;
    try {
      url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    } catch {
      socket.close(4400, 'Invalid URL');
      return;
    }

    const matchId = url.searchParams.get('matchId') || '';
    const rawSince = url.searchParams.get('since');
    const since = rawSince === null ? 0 : Number.parseInt(rawSince, 10);

    if (!MATCH_ID_REGEX.test(matchId)) {
      socket.close(4400, 'Invalid or missing matchId');
      return;
    }
    if (!Number.isInteger(since) || since < 0) {
      socket.close(4400, 'Invalid since cursor');
      return;
    }

    let joined = false;
    try {
      const match = await getMatchById(matchId);
      if (!match) {
        socket.close(4404, 'Match not found');
        return;
      }
      if (socket.readyState !== WebSocket.OPEN) return;

      socket.matchId = matchId;
      socket.since = since;
      socket.lastAppliedSeq = since;
      socket.phase = 'catchup';
      socket.buffer = [];
      socket.deliveryChain = Promise.resolve();
      addSocketToRoom(matchId, socket);
      joined = true;

      socket.on('close', () => {
        removeSocketFromRoom(matchId, socket);
        log.info({ connId, matchId }, 'WebSocket client disconnected');
      });
      socket.on('error', (err) => {
        log.warn({ connId, matchId, err: err.message }, 'WebSocket client error');
      });

      // Subscribe before reading the high-water mark so balls committed during
      // the database read are buffered instead of lost.
      await subscribeMatchChannel(matchId);
      if (socket.readyState !== WebSocket.OPEN) return;

      const fresh = await getMatchById(matchId);
      if (!fresh) {
        socket.close(4404, 'Match not found');
        return;
      }
      const highWater = fresh.lastSeq ?? 0;

      sendJson(socket, { type: 'catchup', phase: 'start', matchId, since, highWater });

      const replay = await getReplayBallEvents(matchId, since, highWater);
      metrics.replays += replay.length;
      for (const ballEvent of replay) {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (ballEvent.seq !== socket.lastAppliedSeq + 1) {
          metrics.sequenceGaps += 1;
          log.error(
            {
              connId,
              matchId,
              expected: socket.lastAppliedSeq + 1,
              seq: ballEvent.seq,
            },
            'Replay returned a non-contiguous sequence'
          );
          socket.close(4008, 'Sequence gap');
          return;
        }
        sendJson(socket, ballEvent);
        socket.lastAppliedSeq = ballEvent.seq;
      }

      if (socket.readyState !== WebSocket.OPEN) return;

      // Switch to live delivery in the same turn as draining the buffer so a
      // Redis message cannot skip the queue or land in both places.
      const buffered = socket.buffer.splice(0);
      socket.phase = 'live';
      const { discard, flush } = partitionBufferedEvents(buffered, highWater);
      for (const raw of flush) enqueueDelivery(socket, raw);
      enqueueDelivery(socket, () => {
        sendJson(socket, {
          type: 'catchup',
          phase: 'live',
          matchId,
          lastSeq: socket.lastAppliedSeq,
        });
      });

      log.info(
        {
          connId,
          matchId,
          since,
          highWater,
          replayed: replay.length,
          discarded: discard.length,
          flushed: flush.length,
          roomSize: rooms.get(matchId)?.size ?? 0,
        },
        'WebSocket catch-up complete'
      );
    } catch (err) {
      log.error({ connId, matchId, err: err.message }, 'Failed to establish WebSocket subscription');
      if (joined) removeSocketFromRoom(matchId, socket);
      socket.close(1011, 'Internal server error');
    }
  });

  // Heartbeat loop to terminate stale connections
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, heartbeatMs);
  heartbeat.unref();

  await ensureRedisSubscriber();

  await new Promise((resolve) => {
    server.listen(port, resolve);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  log.info({ port: actualPort, path: '/ws' }, 'WebSocket Hub listening');

  async function close() {
    clearInterval(heartbeat);
    for (const socket of wss.clients) {
      socket.close(1001, 'Server shutting down');
    }
    await new Promise((resolve) => wss.close(() => resolve()));
    await new Promise((resolve) => server.close(() => resolve()));
    if (subscriber?.isOpen) {
      await subscriber.quit().catch(() => {});
    }
    subscriber = null;
    log.info('WebSocket Hub closed cleanly');
  }

  return {
    server,
    wss,
    port: actualPort,
    close,
    getStats: () => ({
      connectedClients: wss.clients.size,
      subscribedMatches: [...subscribedMatches],
      metrics: { ...metrics },
    }),
  };
}
