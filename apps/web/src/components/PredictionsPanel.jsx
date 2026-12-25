import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5', hint: 'Quiet over' },
  { id: '6-10', label: '6–10', hint: 'Steady over' },
  { id: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionsPanel({ match, user, token, onRequireAuth }) {
  const innings = match?.innings ?? 1;
  const legalBalls = match?.score?.legalBalls ?? 0;
  const currentOver = Math.floor(legalBalls / 6) + 1;
  const overStarted = legalBalls % 6 !== 0;

  const [selected, setSelected] = useState('6-10');
  const [prediction, setPrediction] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const loadMyPrediction = useCallback(async () => {
    if (!match?.id || !token || user?.role !== 'fan') {
      setPrediction(null);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getMyPrediction(match.id, innings, currentOver, token);
      setPrediction(data.prediction || null);
    } catch {
      // Keep UI usable even if lookup fails transiently
    } finally {
      setLoading(false);
    }
  }, [match?.id, innings, currentOver, token, user?.role]);

  useEffect(() => {
    setError(null);
    setSuccess(null);
    loadMyPrediction();
  }, [loadMyPrediction]);

  async function handleSubmit() {
    if (!user || !token) {
      onRequireAuth?.();
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const data = await api.submitPrediction(
        match.id,
        { innings, over: currentOver, bucket: selected },
        token
      );
      setPrediction(data.prediction);
      setSuccess(`Prediction locked for Over ${currentOver}: ${selected} runs.`);
    } catch (err) {
      setError(err.message || 'Could not submit prediction.');
      if (err.status === 409) {
        loadMyPrediction();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card stack-md" aria-labelledby="predict-heading">
      <div className="row-between">
        <div>
          <h3 id="predict-heading" className="card-title">
            Predict Over {currentOver}
          </h3>
          <p className="section-subtitle">
            Innings {innings} · Exact = 10 pts · Adjacent = 3 pts
          </p>
        </div>
        <span className={`badge ${prediction ? 'badge-primary' : overStarted ? 'badge-warning' : 'badge-primary'}`}>
          {prediction ? prediction.status : overStarted ? 'Locked' : 'Open'}
        </span>
      </div>

      {!user ? (
        <div className="alert alert-info">
          <span>Log in as a fan to submit over predictions and climb the leaderboard.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={onRequireAuth}>
            Log In
          </button>
        </div>
      ) : user.role !== 'fan' ? (
        <div className="alert alert-info">
          <span>Signed in as Admin. Predictions are submitted from fan accounts.</span>
        </div>
      ) : (
        <>
          {error && (
            <div className="alert alert-error" role="alert">
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="alert alert-success" role="status">
              <span>{success}</span>
            </div>
          )}

          {loading ? (
            <div className="section-subtitle">Checking your prediction…</div>
          ) : prediction ? (
            <div className="card-subtle stack-sm">
              <div className="row-between">
                <span style={{ color: 'var(--color-text-secondary)', fontSize: 13 }}>
                  Your pick for Over {prediction.over}
                </span>
                <strong className="tabular">{prediction.bucket} runs</strong>
              </div>
              <div className="row-between">
                <span style={{ color: 'var(--color-text-secondary)', fontSize: 13 }}>Status</span>
                <strong style={{ textTransform: 'capitalize' }}>
                  {prediction.status}
                  {prediction.status === 'scored' ? ` · ${prediction.points} pts` : ''}
                </strong>
              </div>
            </div>
          ) : (
            <>
              {overStarted && (
                <div className="alert alert-warning" role="status">
                  <span>
                    Over {currentOver} is already in progress. Predictions lock once the first ball
                    is bowled.
                  </span>
                </div>
              )}

              <div className="bucket-grid" role="radiogroup" aria-label="Predicted runs bucket">
                {BUCKETS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    role="radio"
                    aria-checked={selected === b.id}
                    disabled={overStarted || submitting}
                    className={`bucket-btn ${selected === b.id ? 'is-selected' : ''}`}
                    onClick={() => setSelected(b.id)}
                  >
                    <span className="bucket-label tabular">{b.label}</span>
                    <span className="bucket-hint">{b.hint}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={overStarted || submitting}
                onClick={handleSubmit}
              >
                {submitting ? 'Submitting…' : `Submit Prediction (${selected})`}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
