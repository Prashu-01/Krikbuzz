import { useState } from 'react';
import { api } from '../lib/api.js';
import { Icon } from './Icons.jsx';
import { CommentaryFeed } from './CommentaryFeed.jsx';

const QUICK_DELIVERIES = [
  { label: 'Dot (0)', payload: { batterRuns: 0, extras: 0, extraType: null, wicket: false } },
  { label: 'Single (1)', payload: { batterRuns: 1, extras: 0, extraType: null, wicket: false } },
  { label: 'Four (4)', payload: { batterRuns: 4, extras: 0, extraType: null, wicket: false } },
  { label: 'Six (6)', payload: { batterRuns: 6, extras: 0, extraType: null, wicket: false } },
  { label: 'Wide (+1)', payload: { batterRuns: 0, extras: 1, extraType: 'wide', wicket: false } },
  { label: 'No Ball (+1)', payload: { batterRuns: 0, extras: 1, extraType: 'no_ball', wicket: false } },
  {
    label: 'Wicket',
    payload: { batterRuns: 0, extras: 0, extraType: null, wicket: true, dismissalType: 'bowled' },
  },
];

export function AdminSimulatorView({ match, balls = [], token, onSimulated, onViewMatch }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  async function trigger(delivery = null, label = 'random ball') {
    if (!match?.id || !token) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await api.simulateBall(match.id, delivery ?? {}, token);
      setMessage(
        `Simulated seq #${result.ball.seq} (${label}): ${result.score.runs}/${result.score.wickets} in ${result.score.overs} ov.`
      );
      onSimulated?.(result);
    } catch (err) {
      setError(err.message || 'Simulation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="row-between">
        <div>
          <h2 className="section-title">Admin Match Simulator</h2>
          <p className="section-subtitle">
            Trigger atomic deliveries for Match ID: <strong>{match?.id || 'demo'}</strong>
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onViewMatch}>
          View Live Match
        </button>
      </div>

      {match && (
        <section className="card">
          <div className="scoreboard-meta" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
            <div>
              <div className="meta-label">Score</div>
              <div className="meta-value tabular">
                {match.score?.runs ?? 0}/{match.score?.wickets ?? 0}
              </div>
            </div>
            <div>
              <div className="meta-label">Innings / Overs</div>
              <div className="meta-value tabular">
                {match.innings} · {match.score?.overs ?? '0.0'} ov
              </div>
            </div>
            <div>
              <div className="meta-label">Sequence #</div>
              <div className="meta-value tabular">{match.lastSeq ?? 0}</div>
            </div>
          </div>
        </section>
      )}

      <section className="card stack-md">
        <h3 className="card-title">Manual Delivery Trigger</h3>

        {message && (
          <div className="alert alert-success" role="status">
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => trigger(null, 'random delivery')}
        >
          <Icon name="play" size={16} />
          {busy ? 'Simulating…' : 'Simulate Next Random Ball'}
        </button>

        <div className="chip-row" aria-label="Specific delivery triggers">
          {QUICK_DELIVERIES.map((item) => (
            <button
              key={item.label}
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => trigger(item.payload, item.label)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      <section className="stack-sm">
        <h3 className="card-title">Recent Generated Deliveries</h3>
        <CommentaryFeed balls={balls} maxOvers={2} emptyMessage="No deliveries yet." />
      </section>
    </div>
  );
}
