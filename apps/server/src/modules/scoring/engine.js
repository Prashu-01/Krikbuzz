import { CONVENTIONS } from '../../config/env.js';

/**
 * Formats legal ball count into standard cricket overs notation (e.g., 60 -> "10.0", 62 -> "10.2").
 */
export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / CONVENTIONS.BALLS_PER_OVER);
  const ballsInOver = safeBalls % CONVENTIONS.BALLS_PER_OVER;
  return `${completedOvers}.${ballsInOver}`;
}

/**
 * Run rate formula from system design:
 *   runRate = innings total runs / (legalBalls / 6)
 */
export function calculateRunRate(runs, legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  if (safeBalls === 0) return 0;
  const oversDecimal = safeBalls / CONVENTIONS.BALLS_PER_OVER;
  return Number((runs / oversDecimal).toFixed(2));
}

export function buildScoreObject({ runs = 0, wickets = 0, legalBalls = 0 }) {
  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
  };
}

/**
 * Determines whether a delivery counts as a legal ball toward overs.
 * Wides and no-balls do NOT increment legal_balls.
 */
export function isLegalDelivery(extraType) {
  return extraType !== 'wide' && extraType !== 'no_ball';
}

/**
 * Pure central scoring function (PDF Section 7.3).
 * Computes the delivery details and next authoritative scoreboard projection.
 * Uses 1-based numbering for over and ball.
 */
export function applyDelivery(state, delivery) {
  const batterRuns = Number(delivery.batterRuns ?? 0);
  const extras = Number(delivery.extras ?? 0);
  const extraType = delivery.extraType ?? null;
  const wicket = Boolean(delivery.wicket);
  const dismissalType = wicket ? delivery.dismissalType ?? 'caught' : null;

  const legal = isLegalDelivery(extraType);
  const totalRuns = batterRuns + extras;

  // 1-based over and ball number for the delivery being recorded
  const over = Math.floor(state.legalBalls / CONVENTIONS.BALLS_PER_OVER) + 1;
  const ball = (state.legalBalls % CONVENTIONS.BALLS_PER_OVER) + 1;

  const newRuns = state.runs + totalRuns;
  const newLegalBalls = state.legalBalls + (legal ? 1 : 0);
  const newWickets = Math.min(10, state.wickets + (wicket ? 1 : 0));
  const overCompleted = legal && newLegalBalls > 0 && newLegalBalls % CONVENTIONS.BALLS_PER_OVER === 0;
  const maxLegalBalls = state.totalOvers * CONVENTIONS.BALLS_PER_OVER;
  const inningsCompleted = newWickets >= 10 || newLegalBalls >= maxLegalBalls;
  const nextCurrentOver = Math.floor(newLegalBalls / CONVENTIONS.BALLS_PER_OVER) + 1;

  // Determine strike rotation: odd running runs (batter runs, or bye/leg_bye extras)
  const runningRuns =
    extraType === 'bye' || extraType === 'leg_bye' ? extras : batterRuns;
  const rotateForRuns = runningRuns % 2 === 1;
  const shouldRotate = rotateForRuns !== overCompleted; // XOR: two swaps cancel out

  return {
    ball: {
      innings: state.inningsNumber,
      over,
      ball,
      batterRuns,
      extras,
      extraType,
      totalRuns,
      wicket,
      dismissalType,
      legal,
    },
    nextState: {
      runs: newRuns,
      wickets: newWickets,
      legalBalls: newLegalBalls,
      currentOver: nextCurrentOver,
    },
    score: buildScoreObject({
      runs: newRuns,
      wickets: newWickets,
      legalBalls: newLegalBalls,
    }),
    overCompleted,
    inningsCompleted,
    shouldRotate,
  };
}
