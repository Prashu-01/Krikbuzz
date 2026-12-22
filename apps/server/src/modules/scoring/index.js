/**
 * Scoring module boundary (Step 2)
 * Central pure scoring engine updating runs, wickets, legal_balls, overs, and run_rate.
 * Critical invariant: wides/no-balls increment seq but NOT legal_balls.
 */
export const moduleName = 'scoring';
