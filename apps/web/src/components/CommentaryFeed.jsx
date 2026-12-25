import { BallBadge } from './BallBadge.jsx';

function describeBall(ball) {
  if (ball.commentary) return ball.commentary;

  const outcome = ball.wicket
    ? `WICKET (${ball.dismissalType || 'out'})`
    : ball.extraType === 'wide'
      ? `Wide ball (+${ball.totalRuns})`
      : ball.extraType === 'no_ball'
        ? `No ball (+${ball.totalRuns})`
        : ball.extraType === 'leg_bye'
          ? `${ball.extras} leg bye`
          : ball.extraType === 'bye'
            ? `${ball.extras} bye`
            : ball.batterRuns === 6
              ? 'SIX! Over the boundary rope'
              : ball.batterRuns === 4
                ? 'FOUR! Driven to the boundary'
                : ball.totalRuns === 0
                  ? 'No run'
                  : `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}`;

  return `${ball.bowler} to ${ball.batter} — ${outcome}`;
}

function groupByOver(balls) {
  const groups = new Map();
  // Display newest first
  const reversed = [...balls].sort((a, b) => b.seq - a.seq);
  for (const ball of reversed) {
    const key = `${ball.innings}-${ball.over}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        innings: ball.innings,
        over: ball.over,
        runs: 0,
        wickets: 0,
        balls: [],
      });
    }
    const group = groups.get(key);
    group.balls.push(ball);
    group.runs += Number(ball.totalRuns ?? 0);
    if (ball.wicket) group.wickets += 1;
  }
  return [...groups.values()];
}

export function CommentaryFeed({ balls = [], maxOvers = null, emptyMessage = 'Waiting for the first delivery…' }) {
  if (balls.length === 0) {
    return (
      <div className="card empty-state" role="status">
        {emptyMessage}
      </div>
    );
  }

  const allGroups = groupByOver(balls);
  const groups = maxOvers ? allGroups.slice(0, maxOvers) : allGroups;
  const latestSeq = groups[0]?.balls[0]?.seq;

  return (
    <div className="stack-md" aria-label="Ball-by-ball commentary feed">
      {groups.map((group) => (
        <section key={group.key} className="over-group">
          <div className="over-header">
            <span>
              Innings {group.innings} · Over {group.over}
            </span>
            <span className="tabular">
              {group.runs} run{group.runs === 1 ? '' : 's'}
              {group.wickets > 0 ? ` · ${group.wickets} wkt` : ''}
            </span>
          </div>
          {group.balls.map((ball) => {
            const isLatest = ball.seq === latestSeq;
            return (
              <article
                key={`${ball.matchId}:${ball.seq}`}
                className={`ball-row ${isLatest ? 'ball-row--latest' : ''}`}
              >
                <div className="ball-over-label tabular">
                  {ball.over - 1}.{ball.ball}
                </div>
                <div>
                  <BallBadge ball={ball} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="ball-desc">{describeBall(ball)}</div>
                  <div className="ball-sub tabular">
                    Seq #{ball.seq}
                    {!ball.legal ? ' · Extra delivery' : ''}
                    {isLatest ? ' · Latest' : ''}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}
