export function bucketForRuns(totalRuns) {
  if (totalRuns <= 5) return '0-5';
  if (totalRuns <= 10) return '6-10';
  return '11+';
}

export function pointsForPrediction(predictedBucket, actualBucket) {
  if (predictedBucket === actualBucket) return 10;

  const buckets = ['0-5', '6-10', '11+'];
  return Math.abs(buckets.indexOf(predictedBucket) - buckets.indexOf(actualBucket)) === 1
    ? 3
    : 0;
}

export async function scoreCompletedOver(client, { matchId, innings, over, seq }) {
  const { rows: totals } = await client.query(
    `SELECT COALESCE(SUM(total_runs), 0)::int AS total_runs
     FROM balls
     WHERE match_id = $1 AND innings_number = $2 AND over_number = $3`,
    [matchId, innings, over]
  );
  const totalRuns = totals[0].total_runs;
  const actualBucket = bucketForRuns(totalRuns);

  const { rowCount } = await client.query(
    `INSERT INTO prediction_over_results (match_id, innings, over, total_runs, bucket)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (match_id, innings, over) DO NOTHING`,
    [matchId, innings, over, totalRuns, actualBucket]
  );
  if (rowCount === 0) return false;

  for (const predictedBucket of ['0-5', '6-10', '11+']) {
    await client.query(
      `UPDATE predictions
       SET points = $5, status = 'scored', scored_at = NOW()
       WHERE match_id = $1 AND innings = $2 AND over = $3
         AND bucket = $4 AND status = 'locked'`,
      [
        matchId,
        innings,
        over,
        predictedBucket,
        pointsForPrediction(predictedBucket, actualBucket),
      ]
    );
  }

  const { rows: leaderboard } = await client.query(
    `SELECT
       u.id AS "userId",
       u.name,
       COALESCE(SUM(p.points), 0)::int AS points,
       COUNT(*) FILTER (WHERE p.status = 'scored')::int AS "scoredPredictions",
       COUNT(*)::int AS "totalPredictions"
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY points DESC, u.name ASC, u.id ASC`,
    [matchId]
  );
  const event = {
    type: 'leaderboard',
    matchId,
    innings,
    over,
    leaderboard,
  };
  await client.query(
    `INSERT INTO outbox_events (match_id, seq, event_type, payload)
     VALUES ($1, $2, 'leaderboard', $3::jsonb)`,
    [matchId, seq, JSON.stringify(event)]
  );
  return true;
}
