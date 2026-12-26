import { useState } from 'react';
import { Icon } from './Icons.jsx';

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ChatPanel({
  messages = [],
  hasMore = false,
  loadingMore = false,
  onLoadOlder,
  onSend,
  user,
  onRequireAuth,
  wsStatus,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null); // { kind: 'warning' | 'error', text }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    if (!user) {
      onRequireAuth?.();
      return;
    }

    setSending(true);
    setError(null);
    try {
      await onSend(trimmed);
      setText('');
    } catch (err) {
      if (err.status === 422) {
        setError({
          kind: 'warning',
          text: err.message || 'This message could not be sent. Please keep chat respectful.',
        });
      } else if (err.status === 429) {
        const wait = err.retryAfterSeconds ? ` Try again in ${err.retryAfterSeconds}s.` : '';
        setError({
          kind: 'warning',
          text: `You're sending messages too quickly (limit: 5 per 10 seconds).${wait}`,
        });
      } else if (err.status === 503) {
        setError({
          kind: 'error',
          text:
            err.code === 'RATE_LIMIT_UNAVAILABLE'
              ? 'Chat is temporarily unavailable because its rate limiter is offline. Please try again shortly.'
              : 'Chat moderation is temporarily unavailable. Your message was not posted; please try again shortly.',
        });
      } else {
        setError({
          kind: 'error',
          text: err.message || 'Could not send message.',
        });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card stack-md" aria-labelledby="chat-heading">
      <div className="row-between">
        <div>
          <h3 id="chat-heading" className="card-title">
            Fan Chat
          </h3>
          <p className="section-subtitle">
            Discuss every ball. Messages are reviewed before they are posted.
          </p>
        </div>
        <span className={`badge ${wsStatus === 'live' ? 'badge-primary' : 'badge-warning'}`}>
          {wsStatus === 'live' ? 'Live' : 'Syncing'}
        </span>
      </div>

      {hasMore && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={loadingMore}
          onClick={onLoadOlder}
        >
          {loadingMore ? 'Loading earlier messages…' : 'Load earlier messages'}
        </button>
      )}

      <div className="chat-messages" role="log" aria-live="polite" aria-label="Chat messages">
        {messages.length === 0 ? (
          <div className="empty-state">No messages yet. Say hello to start the match thread!</div>
        ) : (
          messages.map((msg) => {
            const isMine = user && msg.userId === user.id;
            return (
              <div
                key={msg.id}
                className={`chat-bubble ${isMine ? 'chat-bubble--mine' : ''}`}
              >
                <div className="chat-meta">
                  <span className="chat-author">
                    {msg.name}
                    {isMine ? ' (You)' : ''}
                  </span>
                  <span className="chat-time tabular">{formatTime(msg.createdAt)}</span>
                </div>
                <p className="chat-text">{msg.text}</p>
              </div>
            );
          })
        )}
      </div>

      {error && (
        <div
          className={`alert ${error.kind === 'warning' ? 'alert-warning' : 'alert-error'}`}
          role="alert"
        >
          <span>{error.text}</span>
        </div>
      )}

      {!user ? (
        <div className="alert alert-info">
          <span>Log in as a fan to post messages in the live chat.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={onRequireAuth}>
            Log In
          </button>
        </div>
      ) : user.role !== 'fan' ? (
        <div className="alert alert-info">
          <span>Admin accounts are read-only in fan chat.</span>
        </div>
      ) : (
        <form className="chat-form" onSubmit={handleSubmit}>
          <label htmlFor="chat-input" className="sr-only">
            Chat message
          </label>
          <input
            id="chat-input"
            type="text"
            className="input"
            placeholder="Share your take on this over…"
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            disabled={sending}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={sending || !text.trim()}
            aria-label="Send message"
          >
            <Icon name="send" size={16} />
          </button>
        </form>
      )}
    </section>
  );
}
