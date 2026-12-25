import { BallBadge } from './BallBadge.jsx';

function teamCode(name = '') {
  return name.slice(0, 3).toUpperCase();
}

export function ScoreboardCard({ match, recentBalls = [] }) {
  if (!match) return null;

  const [teamA = 'Team A', teamB = 'Team B'] = match.teams || [];
  const battingTeam = match.innings === 2 ? teamB : teamA;
  const bowlingTeam = match.innings === 2 ? teamA : teamB;
  const score = match.score || { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0 };
  const latestBall = recentBalls.length > 0 ? recentBalls[recentBalls.length - 1] : null;
  const lastSix = recentBalls.slice(-8);

  return (
    <section className="scoreboard-card" aria-label="Live scoreboard">
      <div className="row-between" style={{ marginBottom: 12 }}>
        <div className="row">
          <span className="badge badge-live">
            <span className="status-dot status-dot-live" aria-hidden="true" />
            {match.status}
          </span>
          <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 500 }}>
            Innings {match.innings} · Match ID: {match.id}
          </span>
        </div>
        <span className="tabular" style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
          Seq #{match.lastSeq ?? 0}
        </span>
      </div>

      <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="stack-sm" style={{ gap: 6 }}>
          <div className="row">
            <span className="team-pill" aria-hidden="true">
              {teamCode(battingTeam)}
            </span>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{battingTeam}</div>
              <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                Batting vs {bowlingTeam}
              </div>
            </div>
          </div>
        </div>

        <div style={{ textAlign: 'right' }}>
          <div className="scoreboard-score tabular" aria-live="polite">
            {score.runs}/{score.wickets}
          </div>
          <div className="tabular" style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            {score.overs} / 20 ov
          </div>
        </div>
      </div>

      <div className="scoreboard-meta">
        <div>
          <div className="meta-label">Run Rate</div>
          <div className="meta-value tabular">{Number(score.runRate ?? 0).toFixed(2)}</div>
        </div>
        <div>
          <div className="meta-label">Legal Balls</div>
          <div className="meta-value tabular">{score.legalBalls ?? 0}</div>
        </div>
        <div>
          <div className="meta-label">On Strike</div>
          <div
            className="meta-value"
            style={{
              fontSize: 13,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {latestBall?.batter || '—'}
          </div>
        </div>
      </div>

      {lastSix.length > 0 && (
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--color-border)' }}>
          <div
            className="row-between"
            style={{ marginBottom: 8, fontSize: 12, color: 'var(--color-text-secondary)' }}
          >
            <span style={{ fontWeight: 600 }}>Recent deliveries</span>
            {latestBall?.bowler && <span>Bowler: {latestBall.bowler}</span>}
          </div>
          <div className="ball-strip" aria-label="Recent deliveries">
            {lastSix.map((ball) => (
              <BallBadge key={`${ball.matchId}:${ball.seq}`} ball={ball} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
