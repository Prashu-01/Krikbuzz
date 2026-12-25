import { useState } from 'react';
import { api } from '../lib/api.js';
import { Icon } from './Icons.jsx';

export function AuthView({ mode = 'login', onSwitchMode, onSuccess, onCancel }) {
  const isSignup = mode === 'signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = isSignup
        ? await api.signup({ name: name.trim(), email: email.trim(), password })
        : await api.login({ email: email.trim(), password });
      onSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message || (isSignup ? 'Could not create account.' : 'Invalid credentials.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card auth-card stack-md" aria-labelledby="auth-heading">
      <div className="row" style={{ marginBottom: 4 }}>
        <span className="brand-mark" aria-hidden="true">
          <Icon name="cricket" size={18} />
        </span>
        <div>
          <h2 id="auth-heading" className="card-title">
            {isSignup ? 'Create your account' : 'Welcome back'}
          </h2>
          <p className="section-subtitle">
            {isSignup
              ? 'Join Krikbuzz Live and predict every over.'
              : 'Log in to predict overs and chat live.'}
          </p>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      <form className="stack-md" onSubmit={handleSubmit}>
        {isSignup && (
          <div className="field">
            <label htmlFor="auth-name">Full name</label>
            <input
              id="auth-name"
              type="text"
              className="input"
              required
              autoComplete="name"
              placeholder="Rahul Kumar"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            type="email"
            className="input"
            required
            autoComplete="email"
            placeholder="fan@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            type="password"
            className="input"
            required
            minLength={6}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            placeholder="At least 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Please wait…' : isSignup ? 'Create Account' : 'Log In'}
        </button>
      </form>

      <div className="row-between" style={{ fontSize: 13 }}>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setError(null);
            onSwitchMode(isSignup ? 'login' : 'signup');
          }}
        >
          {isSignup ? 'Already have an account? Log In' : 'New here? Sign Up'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Back
          </button>
        )}
      </div>
    </section>
  );
}

export function ProfileView({ user, leaderboardEntry, rank, onBackToMatch, onLogout }) {
  const initials = (user?.name || '?')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <section className="card auth-card stack-lg" aria-labelledby="profile-heading">
      <div className="row">
        <span className="avatar" style={{ width: 44, height: 44, fontSize: 15 }} aria-hidden="true">
          {initials}
        </span>
        <div>
          <h2 id="profile-heading" className="card-title">
            {user.name}
          </h2>
          <p className="section-subtitle">{user.email}</p>
        </div>
        <span className={`badge ${user.role === 'admin' ? 'badge-warning' : 'badge-primary'}`} style={{ marginLeft: 'auto' }}>
          {user.role}
        </span>
      </div>

      <div className="scoreboard-meta" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 0 }}>
        <div>
          <div className="meta-label">Prediction Points</div>
          <div className="meta-value tabular">{leaderboardEntry?.points ?? 0}</div>
        </div>
        <div>
          <div className="meta-label">Match Rank</div>
          <div className="meta-value tabular">{rank ? `#${rank}` : '—'}</div>
        </div>
      </div>

      <div className="stack-sm">
        <button type="button" className="btn btn-primary btn-block" onClick={onBackToMatch}>
          Return to Live Match
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={onLogout}>
          Log Out
        </button>
      </div>
    </section>
  );
}
