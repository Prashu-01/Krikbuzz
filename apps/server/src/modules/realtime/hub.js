import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createRedisClient, matchChannel } from '../../lib/redis.js';
import { createChildLogger } from '../../lib/logger.js';
import { getMatchById } from '../matches/repository.js';

const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * Creates a standalone WebSocket Hub server backed by Redis Pub/Sub.
 * Endpoint contract: ws://localhost:<port>/ws?matchId=demo&since=0
 *
 * Step 3 handles live match subscriptions and ordered Redis fan-out.
 * Step 4 layers subscribe-first replay recovery (buffer -> H -> DB catch-up -> flush).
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
  };

  function safeSend(socket, payload) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(payload);
      return true;
    }
    return false;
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
    for (const socket of clients) {
      if (safeSend(socket, rawMessage)) {
        sent += 1;
        metrics.eventsSent += 1;
      }
    }

    log.info(
      {
        matchId,
        seq: parsed?.seq ?? null,
        eventType: parsed?.type ?? 'unknown',
        recipients: sent,
      },
      'Broadcasted event to local WebSocket subscribers'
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
    if (req.url === '/health' || req.url === '/api/health') {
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

    try {
      const match = await getMatchById(matchId);
      if (!match) {
        socket.close(4404, 'Match not found');
        return;
      }

      // Subscribe to Redis match channel before joining room so Step 4 replay plugs in cleanly
      await subscribeMatchChannel(matchId);

      if (socket.readyState !== WebSocket.OPEN) {
        await unsubscribeMatchChannelIfEmpty(matchId);
        return;
      }

      socket.matchId = matchId;
      socket.since = since;
      addSocketToRoom(matchId, socket);

      log.info(
        { connId, matchId, since, roomSize: rooms.get(matchId)?.size ?? 0 },
        'WebSocket client connected'
      );

      socket.on('close', () => {
        removeSocketFromRoom(matchId, socket);
        log.info({ connId, matchId }, 'WebSocket client disconnected');
      });

      socket.on('error', (err) => {
        log.warn({ connId, matchId, err: err.message }, 'WebSocket client error');
      });
    } catch (err) {
      log.error({ connId, matchId, err: err.message }, 'Failed to establish WebSocket subscription');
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
