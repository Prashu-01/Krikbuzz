import { query } from '../../lib/db.js';
import { calculateRunRate, formatOvers } from '../scoring/index.js';
import { MATCH_ANSWER_REFUSAL, phraseGroundedAnswer } from './llm.js';

export function classifyQuestion(question) {
  const text = question.toLowerCase();
  if (/\b(top scorer|most runs|highest scoring|leading batter)\b/.test(text)) {
    return { type: 'top-scorer' };
  }

  const playerRuns = question.match(
    /\bhow many runs did ([a-z][a-z .'-]{1,60}?) score\b/i
  );
  if (playerRuns) return { type: 'player-runs', player: playerRuns[1].trim() };

  const overRuns = text.match(/\b(?:runs in|score in|scored in) over (\d{1,2})\b/);
  if (overRuns) return { type: 'over-runs', over: Number(overRuns[1]) };
  if (/\b(last over|previous over|what happened in the over)\b/.test(text)) {
    return { type: 'last-over' };
  }

  if (/\b(score|runs|wickets|overs|run rate|current innings)\b/.test(text)) {
    return { type: 'score' };
  }
  return null;
}

async function getFacts(matchId, intent) {
  if (intent.type === 'score') {
    const { rows } = await query(
      `SELECT m.team_a, m.team_b, ms.innings_number, ms.runs, ms.wickets,
              ms.legal_balls, ms.current_over
       FROM matches m
       JOIN match_state ms ON ms.match_id = m.id
       WHERE m.id = $1`,
      [matchId]
    );
    if (!rows[0]) return null;
    return {
      teams: [rows[0].team_a, rows[0].team_b],
      innings: Number(rows[0].innings_number),
      runs: Number(rows[0].runs),
      wickets: Number(rows[0].wickets),
      legalBalls: Number(rows[0].legal_balls),
      overs: formatOvers(rows[0].legal_balls),
      runRate: calculateRunRate(rows[0].runs, rows[0].legal_balls),
      currentOver: Number(rows[0].current_over),
    };
  }

  if (intent.type === 'top-scorer') {
    const { rows } = await query(
      `SELECT b.batter AS player, SUM(b.batter_runs)::int AS runs
       FROM balls b
       WHERE b.match_id = $1
         AND b.innings_number = (SELECT innings_number FROM match_state WHERE match_id = $1)
         AND b.seq > COALESCE((
           SELECT MAX(previous.seq)
           FROM balls previous
           WHERE previous.match_id = $1
             AND previous.innings_number <> (
               SELECT innings_number FROM match_state WHERE match_id = $1
             )
         ), 0)
       GROUP BY b.batter_id, b.batter
       ORDER BY runs DESC, player ASC
       LIMIT 1`,
      [matchId]
    );
    return rows[0]
      ? {
          innings: 'current',
          player: rows[0].player,
          runs: Number(rows[0].runs),
        }
      : null;
  }

  if (intent.type === 'player-runs') {
    const { rows } = await query(
      `SELECT b.batter AS player, SUM(b.batter_runs)::int AS runs
       FROM balls b
       WHERE b.match_id = $1
         AND b.innings_number = (SELECT innings_number FROM match_state WHERE match_id = $1)
         AND b.seq > COALESCE((
           SELECT MAX(previous.seq)
           FROM balls previous
           WHERE previous.match_id = $1
             AND previous.innings_number <> (
               SELECT innings_number FROM match_state WHERE match_id = $1
             )
         ), 0)
         AND LOWER(b.batter) = LOWER($2)
       GROUP BY b.batter_id, b.batter`,
      [matchId, intent.player]
    );
    return rows[0]
      ? {
          innings: 'current',
          player: rows[0].player,
          runs: Number(rows[0].runs),
        }
      : null;
  }

  let over = intent.over;
  let innings;
  if (intent.type === 'last-over') {
    const { rows } = await query(
      `SELECT innings_number, current_over
       FROM match_state WHERE match_id = $1`,
      [matchId]
    );
    if (!rows[0] || Number(rows[0].current_over) <= 1) return null;
    innings = Number(rows[0].innings_number);
    over = Number(rows[0].current_over) - 1;
  } else {
    const { rows } = await query(
      'SELECT innings_number FROM match_state WHERE match_id = $1',
      [matchId]
    );
    if (!rows[0]) return null;
    innings = Number(rows[0].innings_number);
  }

  const { rows } = await query(
    `SELECT
       COALESCE(SUM(total_runs), 0)::int AS runs,
       COUNT(*) FILTER (WHERE wicket)::int AS wickets,
       COUNT(*) FILTER (WHERE legal)::int AS legal_balls,
       COALESCE(
         JSON_AGG(JSON_BUILD_OBJECT(
           'batter', batter,
           'bowler', bowler,
           'runs', total_runs,
           'wicket', wicket,
           'legal', legal
         ) ORDER BY seq),
         '[]'::json
       ) AS deliveries
     FROM balls b
     WHERE b.match_id = $1 AND b.innings_number = $2 AND b.over_number = $3
       AND b.seq > COALESCE((
         SELECT MAX(previous.seq)
         FROM balls previous
         WHERE previous.match_id = $1 AND previous.innings_number <> $2
       ), 0)`,
    [matchId, innings, over]
  );
  if (!rows[0] || Number(rows[0].legal_balls) === 0) return null;
  return {
    innings,
    over,
    runs: Number(rows[0].runs),
    wickets: Number(rows[0].wickets),
    deliveries: rows[0].deliveries,
  };
}

export async function answerMatchQuestion(matchId, question) {
  const intent = classifyQuestion(question);
  if (!intent) return MATCH_ANSWER_REFUSAL;
  const facts = await getFacts(matchId, intent);
  if (!facts) return MATCH_ANSWER_REFUSAL;
  return phraseGroundedAnswer({ ...facts, question });
}
