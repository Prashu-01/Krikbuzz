/**
 * Generates realistic cricket deliveries covering dot balls, singles/twos/threes,
 * boundaries (4s/6s), wickets, and extras (wides, no-balls, byes, leg-byes).
 */
const WEIGHTED_EVENTS = [
  { weight: 26, event: { batterRuns: 0, extras: 0, extraType: null, wicket: false } },
  { weight: 28, event: { batterRuns: 1, extras: 0, extraType: null, wicket: false } },
  { weight: 9, event: { batterRuns: 2, extras: 0, extraType: null, wicket: false } },
  { weight: 2, event: { batterRuns: 3, extras: 0, extraType: null, wicket: false } },
  { weight: 12, event: { batterRuns: 4, extras: 0, extraType: null, wicket: false } },
  { weight: 6, event: { batterRuns: 6, extras: 0, extraType: null, wicket: false } },
  { weight: 5, event: { batterRuns: 0, extras: 1, extraType: 'wide', wicket: false } },
  { weight: 2, event: { batterRuns: 0, extras: 1, extraType: 'no_ball', wicket: false } },
  { weight: 1, event: { batterRuns: 1, extras: 1, extraType: 'no_ball', wicket: false } },
  { weight: 2, event: { batterRuns: 0, extras: 1, extraType: 'leg_bye', wicket: false } },
  { weight: 1, event: { batterRuns: 0, extras: 1, extraType: 'bye', wicket: false } },
  { weight: 6, event: { batterRuns: 0, extras: 0, extraType: null, wicket: true } },
];

const DISMISSAL_TYPES = ['caught', 'bowled', 'lbw', 'run_out'];

const TOTAL_WEIGHT = WEIGHTED_EVENTS.reduce((sum, item) => sum + item.weight, 0);

export function generateRandomDelivery(randomFn = Math.random) {
  let roll = randomFn() * TOTAL_WEIGHT;
  let chosen = WEIGHTED_EVENTS[0].event;

  for (const item of WEIGHTED_EVENTS) {
    roll -= item.weight;
    if (roll <= 0) {
      chosen = item.event;
      break;
    }
  }

  if (chosen.wicket) {
    const dismissalType = DISMISSAL_TYPES[Math.floor(randomFn() * DISMISSAL_TYPES.length)];
    return { ...chosen, dismissalType };
  }

  return { ...chosen, dismissalType: null };
}
