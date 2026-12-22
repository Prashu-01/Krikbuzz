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
