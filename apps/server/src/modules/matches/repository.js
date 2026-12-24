import { query } from '../../lib/db.js';
import { buildScoreObject } from '../scoring/index.js';

function mapMatchRow(row) {
  return {
    id: row.id,
    status: row.status,
    teams: [row.team_a, row.team_b],
    innings: row.innings_number ?? row.current_innings,
    score: buildScoreObject({
      runs: row.runs ?? 0,
      wickets: row.wickets ?? 0,
      legalBalls: row.legal_balls ?? 0,
    }),
    lastSeq: row.last_seq,
  };
}

function mapBallRow(row) {
  return {
    matchId: row.match_id,
    seq: row.seq,
    innings: row.innings_number,
    over: row.over_number,
    ball: row.ball_number,
    batter: row.batter,
    bowler: row.bowler,
    batterRuns: row.batter_runs,
    extras: row.extras,
    totalRuns: row.total_runs,
    wicket: row.wicket,
    legal: row.legal,
    commentary: row.commentary ?? null,
  };
}

export async function listMatches() {
  const { rows } = await query(
    `SELECT
       m.id,
       m.status,
       m.team_a,
       m.team_b,
       m.current_innings,
       m.last_seq,
       ms.innings_number,
       ms.runs,
       ms.wickets,
       ms.legal_balls
     FROM matches m
     LEFT JOIN match_state ms ON ms.match_id = m.id
     ORDER BY (m.id = 'demo') DESC, m.status = 'live' DESC, m.created_at DESC`
  );
  return rows.map(mapMatchRow);
}

export async function getMatchById(matchId) {
  const { rows } = await query(
    `SELECT
       m.id,
       m.status,
       m.team_a,
       m.team_b,
       m.current_innings,
       m.last_seq,
       ms.innings_number,
       ms.runs,
       ms.wickets,
       ms.legal_balls
     FROM matches m
     LEFT JOIN match_state ms ON ms.match_id = m.id
     WHERE m.id = $1`,
    [matchId]
  );
  return rows.length > 0 ? mapMatchRow(rows[0]) : null;
}

/**
 * Exclusive sequence cursor: returns balls where seq > since, ordered ascending.
 */
export async function getBallsSince(matchId, since = 0, limit = 100) {
  const { rows } = await query(
    `SELECT
       b.match_id,
       b.seq,
       b.innings_number,
       b.over_number,
       b.ball_number,
       b.batter,
       b.bowler,
       b.batter_runs,
       b.extras,
       b.total_runs,
       b.wicket,
       b.legal,
       c.text AS commentary
     FROM balls b
     LEFT JOIN commentaries c
       ON c.match_id = b.match_id AND c.ball_seq = b.seq AND c.status = 'ready'
     WHERE b.match_id = $1 AND b.seq > $2
     ORDER BY b.seq ASC
     LIMIT $3`,
    [matchId, since, limit]
  );
  return rows.map(mapBallRow);
}

/**
 * Reconstructs a live `ball` event, including the innings score after that delivery.
 * Running totals reset when the innings number changes (demo innings loop).
 */
function mapReplayRow(row) {
  const event = {
    type: 'ball',
    matchId: row.match_id,
    seq: row.seq,
    innings: row.innings_number,
    over: row.over_number,
    ball: row.ball_number,
    batter: row.batter,
    bowler: row.bowler,
    batterRuns: row.batter_runs,
    extras: row.extras,
    extraType: row.extra_type,
    totalRuns: row.total_runs,
    wicket: row.wicket,
    dismissalType: row.dismissal_type,
    legal: row.legal,
    score: buildScoreObject({
      runs: Number(row.innings_runs),
      wickets: Number(row.innings_wickets),
      legalBalls: Number(row.innings_legal_balls),
    }),
  };
  if (row.commentary) event.commentary = row.commentary;
  return event;
}

/**
 * Balls in the exclusive-inclusive window (since, until], ordered by seq.
 * Used by subscribe-first reconnect replay and live sequence-gap fill.
 * Returns [] when the window is empty.
 */
export async function getReplayBallEvents(matchId, sinceExclusive, untilInclusive) {
  const since = Number(sinceExclusive);
  const until = Number(untilInclusive);
  if (!Number.isInteger(since) || !Number.isInteger(until) || until <= since) {
    return [];
  }

  const { rows } = await query(
    `WITH ordered AS (
       SELECT
         b.match_id,
         b.seq,
         b.innings_number,
         b.over_number,
         b.ball_number,
         b.batter,
         b.bowler,
         b.batter_runs,
         b.extras,
         b.extra_type,
         b.total_runs,
         b.wicket,
         b.dismissal_type,
         b.legal,
         LAG(b.innings_number) OVER (ORDER BY b.seq) AS prev_innings
       FROM balls b
       WHERE b.match_id = $1 AND b.seq <= $3
     ),
     stinted AS (
       SELECT
         ordered.*,
         SUM(CASE WHEN prev_innings IS DISTINCT FROM innings_number THEN 1 ELSE 0 END)
           OVER (ORDER BY seq) AS stint
       FROM ordered
     ),
     scored AS (
       SELECT
         s.match_id,
         s.seq,
         s.innings_number,
         s.over_number,
         s.ball_number,
         s.batter,
         s.bowler,
         s.batter_runs,
         s.extras,
         s.extra_type,
         s.total_runs,
         s.wicket,
         s.dismissal_type,
         s.legal,
         SUM(s.total_runs) OVER (PARTITION BY s.stint ORDER BY s.seq) AS innings_runs,
         SUM(CASE WHEN s.wicket THEN 1 ELSE 0 END) OVER (PARTITION BY s.stint ORDER BY s.seq) AS innings_wickets,
         SUM(CASE WHEN s.legal THEN 1 ELSE 0 END) OVER (PARTITION BY s.stint ORDER BY s.seq) AS innings_legal_balls,
         c.text AS commentary
       FROM stinted s
       LEFT JOIN commentaries c
         ON c.match_id = s.match_id AND c.ball_seq = s.seq AND c.status = 'ready'
     )
     SELECT * FROM scored
     WHERE seq > $2
     ORDER BY seq ASC`,
    [matchId, since, until]
  );

  return rows.map(mapReplayRow);
}
