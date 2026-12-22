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

export const moduleName = 'scoring';
