import { Icon } from './Icons.jsx';

export function AskDeferredView() {
  return (
    <section className="card stack-md" aria-labelledby="ask-heading">
      <div className="row">
        <span className="badge badge-warning">Deferred Phase</span>
      </div>
      <div className="row" style={{ color: 'var(--color-primary)' }}>
        <Icon name="spark" size={20} />
        <h2 id="ask-heading" className="card-title">
          Ask the Match
        </h2>
      </div>
      <p className="section-subtitle" style={{ fontSize: 14, lineHeight: '22px' }}>
        Natural-language match Q&amp;A and async AI ball commentary are intentionally deferred to the
        AI integration phase (Step 7). Per the system design, the live scoreboard, ball-by-ball
        replay, predictions, leaderboard, and fan chat stay fully available without any LLM
        dependency.
      </p>
      <div className="card-subtle">
        <div className="meta-label" style={{ marginBottom: 6 }}>
          Planned capabilities
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--color-text-secondary)', fontSize: 13 }}>
          <li>Grounded PostgreSQL stats queries (top scorer, wickets, previous-over events)</li>
          <li>Explicit refusal when match data cannot answer a question</li>
          <li>Asynchronous one-line commentary attached per delivery sequence number</li>
        </ul>
      </div>
    </section>
  );
}
