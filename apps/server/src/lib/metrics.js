/**
 * Lightweight zero-dependency observability metrics & alert evaluation (PDF pp. 13–14).
 * Tracks counters and latency summaries per process, exposed on /api/metrics and WS /metrics.
 */

function createLatencyStat() {
  return { count: 0, totalMs: 0, minMs: null, maxMs: 0, lastMs: 0 };
}

function recordLatency(stat, ms) {
  const value = Math.max(0, Number(ms) || 0);
  stat.count += 1;
  stat.totalMs += value;
  stat.lastMs = value;
  stat.minMs = stat.minMs === null ? value : Math.min(stat.minMs, value);
  stat.maxMs = Math.max(stat.maxMs, value);
}

function snapshotLatency(stat) {
  return {
    count: stat.count,
    avgMs: stat.count > 0 ? Number((stat.totalMs / stat.count).toFixed(2)) : 0,
    minMs: stat.minMs ?? 0,
    maxMs: stat.maxMs,
    lastMs: stat.lastMs,
  };
}

const state = {
  startedAt: new Date().toISOString(),
  counters: {
    httpRequestsTotal: 0,
    httpErrorsTotal: 0,
    ballsCommittedTotal: 0,
    outboxPublishedTotal: 0,
    outboxFailedTotal: 0,
    redisErrorsTotal: 0,
    wsReplaysTotal: 0,
    wsGapFillsTotal: 0,
    wsSequenceGapsTotal: 0,
  },
  latencies: {
    ballCommitMs: createLatencyStat(),
    outboxLagMs: createLatencyStat(),
    outboxPublishMs: createLatencyStat(),
  },
};

export const metrics = {
  inc(name, delta = 1) {
    if (Object.hasOwn(state.counters, name)) {
      state.counters[name] += delta;
    }
  },
  recordBallCommit(ms) {
    state.counters.ballsCommittedTotal += 1;
    recordLatency(state.latencies.ballCommitMs, ms);
  },
  recordOutboxPublish({ publishMs, outboxLagMs }) {
    state.counters.outboxPublishedTotal += 1;
    recordLatency(state.latencies.outboxPublishMs, publishMs);
    recordLatency(state.latencies.outboxLagMs, outboxLagMs);
  },
  snapshot() {
    return {
      startedAt: state.startedAt,
      uptimeSeconds: Math.floor(process.uptime()),
      counters: { ...state.counters },
      latencies: {
        ballCommitMs: snapshotLatency(state.latencies.ballCommitMs),
        outboxLagMs: snapshotLatency(state.latencies.outboxLagMs),
        outboxPublishMs: snapshotLatency(state.latencies.outboxPublishMs),
      },
    };
  },
};

/**
 * Evaluates alert thresholds from PDF p.14.
 */
export function evaluateAlerts({
  outboxPending = 0,
  sequenceGaps = 0,
  secondsSinceLastDemoBall = null,
  dbPool = null,
  dbOk = true,
  redisOk = true,
} = {}) {
  const alerts = [];
  if (!dbOk) alerts.push({ code: 'DB_UNAVAILABLE', severity: 'critical', message: 'PostgreSQL health check failed' });
  if (!redisOk) alerts.push({ code: 'REDIS_UNAVAILABLE', severity: 'critical', message: 'Redis health check failed' });
  if (outboxPending > 100) {
    alerts.push({
      code: 'OUTBOX_BACKLOG_HIGH',
      severity: 'warning',
      message: `Unpublished outbox backlog is ${outboxPending}`,
    });
  }
  if (sequenceGaps >= 3) {
    alerts.push({
      code: 'REPEATED_SEQUENCE_GAPS',
      severity: 'warning',
      message: `Observed ${sequenceGaps} sequence gaps`,
    });
  }
  if (secondsSinceLastDemoBall !== null && secondsSinceLastDemoBall > 30) {
    alerts.push({
      code: 'SIMULATOR_INACTIVE',
      severity: 'warning',
      message: `No demo ball committed for ${Math.round(secondsSinceLastDemoBall)}s`,
    });
  }
  if (dbPool && dbPool.waiting > 0) {
    alerts.push({
      code: 'DB_POOL_SATURATED',
      severity: 'warning',
      message: `${dbPool.waiting} queries waiting for a PostgreSQL connection`,
    });
  }
  return alerts;
}
