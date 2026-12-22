import { useEffect, useState } from 'react';
import { API_BASE_URL } from './lib/config.js';

function statusClass(status) {
  if (status === 'ok') return 'badge badge--ok';
  if (status === 'unconfigured' || status === 'deferred' || status === 'loading') {
    return 'badge badge--warn';
  }
  return 'badge badge--error';
}

export default function App() {
  const [health, setHealth] = useState({ state: 'loading', data: null, error: null });

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/health/ready`)
      .then(async (res) => {
        const body = await res.json();
        if (!active) return;
        setHealth({ state: res.ok ? 'ok' : 'degraded', data: body, error: null });
      })
      .catch((err) => {
        if (!active) return;
        setHealth({ state: 'error', data: null, error: err.message });
      });

    return () => {
      active = false;
    };
  }, []);

  const services = health.data?.services;

  return (
    <main className="app-shell">
      <header className="header">
        <h1 className="brand">Krikbuzz Live</h1>
        <span className={statusClass(health.state)} aria-live="polite">
          {health.state === 'loading' ? 'Checking API…' : `API: ${health.state}`}
        </span>
      </header>

      <section className="card" aria-labelledby="setup-heading">
        <h2 id="setup-heading">Step 0 — Workspace Ready</h2>
        <p className="muted">
          Mobile-first Vite + React shell connected to the Express API proxy. Match list, live
          scoreboard, ball-by-ball replay feed, predictions, leaderboard, and chat will be wired in
          upcoming steps.
        </p>
      </section>

      <section className="card" aria-labelledby="services-heading">
        <h2 id="services-heading">Backend Readiness</h2>
        {health.error ? (
          <p className="muted">
            Could not reach <code>/api/health/ready</code> ({health.error}). Start the server with{' '}
            <code>npm run dev:server</code>.
          </p>
        ) : (
          <ul className="status-list">
            <li className="status-row">
              <span>PostgreSQL</span>
              <span className={statusClass(services?.postgres?.status || 'loading')}>
                {services?.postgres?.status || 'loading'}
              </span>
            </li>
            <li className="status-row">
              <span>Redis</span>
              <span className={statusClass(services?.redis?.status || 'loading')}>
                {services?.redis?.status || 'loading'}
              </span>
            </li>
            <li className="status-row">
              <span>AI Features</span>
              <span className={statusClass(services?.ai?.status || 'deferred')}>
                {services?.ai?.status || 'deferred'}
              </span>
            </li>
          </ul>
        )}
      </section>
    </main>
  );
}
