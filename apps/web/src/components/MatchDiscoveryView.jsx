import { useState } from 'react';
import { Icon } from './Icons.jsx';

const FILTERS = ['all', 'live', 'upcoming', 'completed'];

function teamCode(name = '') {
  return name.slice(0, 3).toUpperCase();
}

export function MatchDiscoveryView({ matches, loading, error, onRetry, onSelectMatch, onNavigate }) {
  const [filter, setFilter] = useState('all');

  const filtered = matches.filter((m) => filter === 'all' || m.status === filter);

  return (
    <div className="stack-lg">
      <div>
        <h2 className="section-title">Follow the game. Feel every ball.</h2>
        <p className="section-subtitle">
          Live authoritative scores, over predictions, and fan discussions in one match centre.
        </p>
      </div>

      <div className="chip-row" role="group" aria-label="Filter matches by status">
        {FILTERS.map((key) => (
          <button
            key={key}
            type="button"
            className={`chip ${filter === key ? 'is-active' : ''}`}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {key.charAt(0).toUpperCase() + key.slice(1)}
          </button>
        ))}
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="card empty-state">Loading matches…</div>
      ) : filtered.length === 0 ? (
        <div className="card empty-state">No {filter === 'all' ? '' : filter} matches found.</div>
      ) : (
        <div className="stack-md">
          {filtered.map((match) => {
            const [teamA = 'Team A', teamB = 'Team B'] = match.teams || [];
            const isLive = match.status === 'live';
            return (
              <button
                key={match.id}
                type="button"
                className="card match-card"
                onClick={() => onSelectMatch(match.id)}
              >
                <div className="row-between" style={{ marginBottom: 12 }}>
                  <div className="row">
                    <span className={`badge ${isLive ? 'badge-live' : 'badge-neutral'}`}>
                      {isLive && <span className="status-dot status-dot-live" aria-hidden="true" />}
                      {match.status}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
                      Match ID: {match.id}
                    </span>
                  </div>
                  <span
                    className="tabular"
                    style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)' }}
                  >
                    CRR {Number(match.score?.runRate ?? 0).toFixed(2)}
                  </span>
                </div>

                <div className="row-between" style={{ gap: 12 }}>
                  <div className="stack-sm" style={{ gap: 8 }}>
                    <div className="row">
                      <span className="team-pill" aria-hidden="true">
                        {teamCode(teamA)}
                      </span>
                      <span style={{ fontSize: 15, fontWeight: 600 }}>{teamA}</span>
                      {match.innings === 1 && (
                        <span className="badge badge-primary">Batting</span>
                      )}
                    </div>
                    <div className="row">
                      <span className="team-pill" aria-hidden="true">
                        {teamCode(teamB)}
                      </span>
                      <span style={{ fontSize: 15, fontWeight: 600 }}>{teamB}</span>
                      {match.innings === 2 && (
                        <span className="badge badge-primary">Batting</span>
                      )}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div className="tabular" style={{ fontSize: 24, fontWeight: 700 }}>
                      {match.score?.runs ?? 0}/{match.score?.wickets ?? 0}
                    </div>
                    <div
                      className="tabular"
                      style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}
                    >
                      {match.score?.overs ?? '0.0'} / 20 ov
                    </div>
                  </div>
                </div>

                <div
                  className="row-between"
                  style={{
                    marginTop: 14,
                    paddingTop: 12,
                    borderTop: '1px solid var(--color-border)',
                    color: 'var(--color-primary)',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  <span>Open Match Centre</span>
                  <Icon name="arrowRight" size={16} />
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div>
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Quick Access
        </h3>
        <div className="quick-grid">
          <button
            type="button"
            className="card match-card"
            onClick={() => onNavigate('predict')}
          >
            <div className="row" style={{ color: 'var(--color-primary)', marginBottom: 4 }}>
              <Icon name="bolt" size={16} />
              <strong style={{ fontSize: 14 }}>Predictions</strong>
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Predict runs per over
            </div>
          </button>
          <button
            type="button"
            className="card match-card"
            onClick={() => onNavigate('leaderboard')}
          >
            <div className="row" style={{ color: 'var(--color-primary)', marginBottom: 4 }}>
              <Icon name="trophy" size={16} />
              <strong style={{ fontSize: 14 }}>Leaderboard</strong>
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Top match predictors
            </div>
          </button>
          <button
            type="button"
            className="card match-card"
            onClick={() => onNavigate('chat')}
          >
            <div className="row" style={{ color: 'var(--color-primary)', marginBottom: 4 }}>
              <Icon name="chat" size={16} />
              <strong style={{ fontSize: 14 }}>Fan Chat</strong>
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              Live room discussion
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
