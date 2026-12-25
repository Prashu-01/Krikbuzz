function initials(name = '?') {
  return name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function LeaderboardPanel({ entries = [], currentUserId = null, loading = false, error = null, onRetry }) {
  return (
    <section className="card stack-md" aria-labelledby="lb-heading">
      <div className="row-between">
        <div>
          <h3 id="lb-heading" className="card-title">
            Match Leaderboard
          </h3>
          <p className="section-subtitle">Accumulated prediction points</p>
        </div>
        {onRetry && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
            Refresh
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="empty-state">Loading leaderboard…</div>
      ) : entries.length === 0 ? (
        <div className="empty-state">
          No predictions scored yet. Submit a prediction before an over starts to appear here.
        </div>
      ) : (
        <>
          {entries.length >= 3 && (
            <div className="podium-grid" aria-label="Top three predictors">
              {entries.slice(0, 3).map((entry, idx) => (
                <div
                  key={entry.userId}
                  className={`podium-card ${idx === 0 ? 'podium-card--first' : ''}`}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
                    #{idx + 1}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>
                    {entry.name}
                  </div>
                  <div className="tabular" style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                    {entry.points} pts
                  </div>
                </div>
              ))}
            </div>
          )}

          <table className="lb-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Fan</th>
                <th style={{ textAlign: 'right' }}>Picks</th>
                <th style={{ textAlign: 'right' }}>Points</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, idx) => {
                const isMe = currentUserId && entry.userId === currentUserId;
                return (
                  <tr key={entry.userId} className={isMe ? 'lb-row--me' : ''}>
                    <td className="tabular" style={{ fontWeight: 600 }}>
                      #{idx + 1}
                    </td>
                    <td>
                      <div className="row">
                        <span className="avatar" aria-hidden="true">
                          {initials(entry.name)}
                        </span>
                        <span style={{ fontWeight: isMe ? 700 : 500 }}>
                          {entry.name}
                          {isMe ? ' (You)' : ''}
                        </span>
                      </div>
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', color: 'var(--color-text-secondary)' }}>
                      {entry.scoredPredictions}/{entry.totalPredictions}
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>
                      {entry.points}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
