export function ConnectionBanner({ status, lastSeq, reconnectAttempt, onRetry }) {
  if (status === 'live') {
    return (
      <div className="row" role="status" aria-live="polite">
        <span className="badge badge-primary">
          <span className="status-dot status-dot-ok" aria-hidden="true" />
          Live feed connected
        </span>
        <span className="tabular" style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>
          Seq #{lastSeq}
        </span>
      </div>
    );
  }

  if (status === 'catching-up') {
    return (
      <div className="alert alert-warning" role="status" aria-live="polite">
        <span>
          <strong>Catching up…</strong> Replaying missed deliveries from seq #{lastSeq}.
        </span>
      </div>
    );
  }

  if (status === 'connecting') {
    return (
      <div className="alert alert-info" role="status" aria-live="polite">
        <span>Connecting to live match stream…</span>
      </div>
    );
  }

  return (
    <div className="alert alert-error" role="status" aria-live="polite">
      <span>
        <strong>Connection lost.</strong> Reconnecting
        {reconnectAttempt > 0 ? ` (attempt ${reconnectAttempt})` : ''} from seq #{lastSeq}…
      </span>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
