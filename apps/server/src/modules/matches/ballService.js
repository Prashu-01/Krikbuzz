import crypto from 'node:crypto';
import { withTransaction } from '../../lib/db.js';
import { AppError } from '../../lib/errors.js';
import { createChildLogger } from '../../lib/logger.js';
import { metrics } from '../../lib/metrics.js';
import { applyDelivery, generateRandomDelivery } from '../scoring/index.js';
import { scoreCompletedOver } from '../predictions/scoring.js';

function pickNextBatter(battingPlayers, activeIds, wicketCount) {
  // Choose the next player in batting order not currently at the crease
  const nextIndex = Math.min(battingPlayers.length - 1, wicketCount + 1);
  const candidate = battingPlayers[nextIndex];
  if (candidate && !activeIds.has(candidate.id)) return candidate.id;
  return battingPlayers.find((p) => !activeIds.has(p.id))?.id ?? candidate?.id ?? null;
}

function pickNextBowler(bowlingPlayers, currentBowlerId) {
  // Prefer specialist/tail-end bowlers (last 5 players in seeded order)
  const pool = bowlingPlayers.slice(-5);
  const candidates = pool.filter((p) => p.id !== currentBowlerId);
  const list = candidates.length > 0 ? candidates : bowlingPlayers;
  return list[Math.floor(Math.random() * list.length)]?.id ?? currentBowlerId;
}

/**
 * Atomically allocates the next seq, inserts the immutable ball record,
 * updates match_state projection, and inserts a pending outbox_events row
 * inside a single PostgreSQL transaction (PDF Section 7.1).
 */
export async function commitDelivery(matchId, deliveryInput = null, meta = {}) {
  const start = Date.now();
  const delivery = deliveryInput ?? generateRandomDelivery();

  const result = await withTransaction(async (client) => {
    // 1. Lock match_state row FIRST everywhere to guarantee serializable seq allocation
    //    and avoid deadlocks with future prediction over-start locking.
    const stateRes = await client.query(
      `SELECT
         match_id, innings_number, runs, wickets, legal_balls,
         current_over, total_overs, striker_id, non_striker_id, bowler_id
       FROM match_state
       WHERE match_id = $1
       FOR UPDATE`,
      [matchId]
    );

    if (stateRes.rowCount === 0) {
      throw new AppError(404, 'Match not found', 'MATCH_NOT_FOUND');
    }

    // Lock matches row to read/update authoritative last_seq
    const matchRes = await client.query(
      `SELECT id, status, team_a, team_b, current_innings, last_seq
       FROM matches
       WHERE id = $1
       FOR UPDATE`,
      [matchId]
    );
    const match = matchRes.rows[0];
    let stateRow = stateRes.rows[0];

    // Load innings rows & team rosters
    const inningsRes = await client.query(
      `SELECT id, innings_number, batting_team, bowling_team, status
       FROM innings
       WHERE match_id = $1
       ORDER BY innings_number ASC`,
      [matchId]
    );
    const inningsMap = new Map(inningsRes.rows.map((row) => [row.innings_number, row]));

    const playersRes = await client.query(
      `SELECT id, name, team_id
       FROM players
       WHERE team_id = ANY($1::text[])
       ORDER BY id ASC`,
      [[match.team_a, match.team_b]]
    );
    const playersById = new Map(playersRes.rows.map((p) => [p.id, p]));
    const playersByTeam = (team) => playersRes.rows.filter((p) => p.team_id === team);

    // 2. If the previous ball ended the innings, transition/loop BEFORE recording the next ball
    //    so every delivery belongs to an active innings while seq stays strictly monotonic.
    let inningsTransitioned = false;
    const maxLegalBalls = stateRow.total_overs * 6;
    if (stateRow.wickets >= 10 || stateRow.legal_balls >= maxLegalBalls) {
      inningsTransitioned = true;
      const nextInningsNumber = stateRow.innings_number === 1 && inningsMap.has(2) ? 2 : 1;
      const nextInnings = inningsMap.get(nextInningsNumber);

      if (nextInningsNumber === 2) {
        await client.query(
          `UPDATE innings SET status = CASE WHEN innings_number = 1 THEN 'completed' WHEN innings_number = 2 THEN 'live' ELSE status END
           WHERE match_id = $1`,
          [matchId]
        );
      } else {
        // Demo match loops continuously back to innings 1 (seq NEVER resets)
        await client.query(
          `UPDATE innings SET status = CASE WHEN innings_number = 1 THEN 'live' ELSE 'upcoming' END
           WHERE match_id = $1`,
          [matchId]
        );
      }

      const nextBatting = playersByTeam(nextInnings.batting_team);
      const nextBowling = playersByTeam(nextInnings.bowling_team);
      stateRow = {
        ...stateRow,
        innings_number: nextInningsNumber,
        runs: 0,
        wickets: 0,
        legal_balls: 0,
        current_over: 1,
        striker_id: nextBatting[0]?.id ?? stateRow.striker_id,
        non_striker_id: nextBatting[1]?.id ?? stateRow.non_striker_id,
        bowler_id: nextBowling[nextBowling.length - 1]?.id ?? stateRow.bowler_id,
      };
    }

    const currentInnings = inningsMap.get(stateRow.innings_number);
    const battingPlayers = playersByTeam(currentInnings.batting_team);
    const bowlingPlayers = playersByTeam(currentInnings.bowling_team);

    const striker = playersById.get(stateRow.striker_id) ?? battingPlayers[0];
    const bowler = playersById.get(stateRow.bowler_id) ?? bowlingPlayers[0];

    // 3. Run pure central scoring calculation
    const scoring = applyDelivery(
      {
        inningsNumber: stateRow.innings_number,
        runs: stateRow.runs,
        wickets: stateRow.wickets,
        legalBalls: stateRow.legal_balls,
        totalOvers: stateRow.total_overs,
      },
      delivery
    );

    // 4. Allocate strictly increasing seq
    const seq = match.last_seq + 1;
    const ballId = `ball_${matchId}_${seq}`;

    // 5. Insert immutable ball record (UNIQUE (match_id, seq))
    await client.query(
      `INSERT INTO balls (
         id, match_id, seq, innings_id, innings_number, over_number, ball_number,
         batter, bowler, batter_id, bowler_id,
         batter_runs, extras, extra_type, total_runs,
         wicket, dismissal_type, legal
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11,
         $12, $13, $14, $15,
         $16, $17, $18
       )`,
      [
        ballId,
        matchId,
        seq,
        currentInnings.id,
        scoring.ball.innings,
        scoring.ball.over,
        scoring.ball.ball,
        striker?.name ?? 'Batter',
        bowler?.name ?? 'Bowler',
        striker?.id ?? null,
        bowler?.id ?? null,
        scoring.ball.batterRuns,
        scoring.ball.extras,
        scoring.ball.extraType,
        scoring.ball.totalRuns,
        scoring.ball.wicket,
        scoring.ball.dismissalType,
        scoring.ball.legal,
      ]
    );

    // Compute next crease players
    let nextStrikerId = stateRow.striker_id;
    let nextNonStrikerId = stateRow.non_striker_id;
    let nextBowlerId = stateRow.bowler_id;

    if (scoring.ball.wicket && !scoring.inningsCompleted) {
      const activeIds = new Set([nextStrikerId, nextNonStrikerId]);
      nextStrikerId = pickNextBatter(battingPlayers, activeIds, scoring.nextState.wickets);
    }
    if (scoring.shouldRotate) {
      [nextStrikerId, nextNonStrikerId] = [nextNonStrikerId, nextStrikerId];
    }
    if (scoring.overCompleted && !scoring.inningsCompleted) {
      nextBowlerId = pickNextBowler(bowlingPlayers, nextBowlerId);
    }

    // 6. Update scoreboard projection & match last_seq
    await client.query(
      `UPDATE match_state
       SET
         innings_number = $2,
         runs = $3,
         wickets = $4,
         legal_balls = $5,
         current_over = $6,
         striker_id = $7,
         non_striker_id = $8,
         bowler_id = $9,
         updated_at = NOW()
       WHERE match_id = $1`,
      [
        matchId,
        stateRow.innings_number,
        scoring.nextState.runs,
        scoring.nextState.wickets,
        scoring.nextState.legalBalls,
        scoring.nextState.currentOver,
        nextStrikerId,
        nextNonStrikerId,
        nextBowlerId,
      ]
    );

    await client.query(
      `UPDATE matches
       SET last_seq = $2, current_innings = $3, status = 'live', updated_at = NOW()
       WHERE id = $1`,
      [matchId, seq, stateRow.innings_number]
    );

    // 7. Insert transactional outbox event matching the WebSocket `ball` contract (PDF p.7)
    const ballEvent = {
      type: 'ball',
      matchId,
      seq,
      innings: scoring.ball.innings,
      over: scoring.ball.over,
      ball: scoring.ball.ball,
      batter: striker?.name ?? 'Batter',
      bowler: bowler?.name ?? 'Bowler',
      batterRuns: scoring.ball.batterRuns,
      extras: scoring.ball.extras,
      extraType: scoring.ball.extraType,
      totalRuns: scoring.ball.totalRuns,
      wicket: scoring.ball.wicket,
      dismissalType: scoring.ball.dismissalType,
      legal: scoring.ball.legal,
      score: scoring.score,
    };

    const outboxRes = await client.query(
      `INSERT INTO outbox_events (match_id, seq, event_type, payload)
       VALUES ($1, $2, 'ball', $3::jsonb)
       RETURNING id`,
      [matchId, seq, JSON.stringify(ballEvent)]
    );

    const overScored = scoring.overCompleted
      ? await scoreCompletedOver(client, {
          matchId,
          innings: scoring.ball.innings,
          over: scoring.ball.over,
          seq,
        })
      : false;

    return {
      ball: {
        matchId,
        seq,
        innings: scoring.ball.innings,
        over: scoring.ball.over,
        ball: scoring.ball.ball,
        batter: striker?.name ?? 'Batter',
        bowler: bowler?.name ?? 'Bowler',
        batterRuns: scoring.ball.batterRuns,
        extras: scoring.ball.extras,
        extraType: scoring.ball.extraType,
        totalRuns: scoring.ball.totalRuns,
        wicket: scoring.ball.wicket,
        dismissalType: scoring.ball.dismissalType,
        legal: scoring.ball.legal,
        commentary: null,
      },
      score: scoring.score,
      outboxEventId: outboxRes.rows[0].id,
      overCompleted: scoring.overCompleted,
      overScored,
      inningsCompleted: scoring.inningsCompleted,
      inningsTransitioned,
    };
  });

  const log = createChildLogger({
    matchId,
    seq: result.ball.seq,
    eventId: result.outboxEventId,
    ...(meta.source ? { source: meta.source } : {}),
  });

  const commitMs = Date.now() - start;
  metrics.recordBallCommit(commitMs);

  log.info(
    {
      innings: result.ball.innings,
      over: result.ball.over,
      ball: result.ball.ball,
      legal: result.ball.legal,
      totalRuns: result.ball.totalRuns,
      wicket: result.ball.wicket,
      score: result.score,
      commitMs,
      traceId: meta.traceId ?? crypto.randomUUID(),
    },
    'Ball committed with outbox event'
  );

  return result;
}
