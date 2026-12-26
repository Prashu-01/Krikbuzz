import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { Icon } from './Icons.jsx';

const SUGGESTED_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'How many runs did Virat Kohli score?',
  'What happened in the last over?',
];

function getErrorMessage(error) {
  if (error.status === 401) return 'Your session has expired. Log in again to ask a question.';
  if (error.status === 403) return 'Ask the Match is available to fan accounts.';
  if (error.status === 429) {
    const wait = error.retryAfterSeconds ? ` Try again in ${error.retryAfterSeconds}s.` : '';
    return `You have reached the Ask the Match request limit.${wait}`;
  }
  if (error.status === 503) {
    return 'Ask the Match is currently unavailable. Please try again shortly.';
  }
  return error.message || 'Could not get an answer. Please try again.';
}

export function AskMatchView({ matchId, token, user, onRequireAuth }) {
  const [question, setQuestion] = useState('');
  const [conversation, setConversation] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const activeMatchId = useRef(matchId);
  activeMatchId.current = matchId;

  useEffect(() => {
    setQuestion('');
    setConversation([]);
    setSending(false);
    setError('');
  }, [matchId]);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedQuestion = question.trim();
    if (!trimmedQuestion || sending) return;
    if (!user || !token) {
      onRequireAuth?.();
      return;
    }

    setSending(true);
    setError('');
    const requestMatchId = matchId;
    try {
      const result = await api.askMatch(requestMatchId, trimmedQuestion, token);
      if (activeMatchId.current !== requestMatchId) return;
      if (typeof result?.answer !== 'string') {
        throw new Error('The answer service returned an invalid response.');
      }
      setConversation((previous) => [
        ...previous,
        {
          id: `${Date.now()}-${previous.length}`,
          question: trimmedQuestion,
          answer: result.answer,
        },
      ]);
      setQuestion('');
    } catch (requestError) {
      if (activeMatchId.current !== requestMatchId) return;
      setError(getErrorMessage(requestError));
      if (requestError.status === 401) onRequireAuth?.();
    } finally {
      if (activeMatchId.current === requestMatchId) setSending(false);
    }
  }

  return (
    <section className="card stack-md" aria-labelledby="ask-heading">
      <div className="row">
        <span className="badge badge-primary">Grounded match answers</span>
      </div>
      <div className="row ask-title">
        <Icon name="spark" size={20} />
        <h2 id="ask-heading" className="card-title">
          Ask the Match
        </h2>
      </div>
      <p className="section-subtitle">
        Ask about the live score, top scorer, player runs, or recent overs. Answers use
        available match data; unsupported questions are declined.
      </p>

      <div className="ask-prompts" aria-label="Suggested questions">
        {SUGGESTED_QUESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setQuestion(suggestion)}
            disabled={sending}
          >
            {suggestion}
          </button>
        ))}
      </div>

      {conversation.length > 0 && (
        <div className="ask-conversation" role="log" aria-live="polite" aria-relevant="additions">
          {conversation.map((entry) => (
            <article key={entry.id} className="ask-exchange">
              <p className="ask-question">
                <strong>You asked</strong>
                <span>{entry.question}</span>
              </p>
              <p className="ask-answer">
                <strong>Match answer</strong>
                <span>{entry.answer}</span>
              </p>
            </article>
          ))}
        </div>
      )}

      {sending && (
        <div className="alert alert-info" role="status">
          Checking the available match data…
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!user ? (
        <div className="alert alert-info">
          <span>Log in as a fan to ask the match a question.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={onRequireAuth}>
            Log In
          </button>
        </div>
      ) : user.role !== 'fan' ? (
        <div className="alert alert-info" role="status">
          Ask the Match is available to fan accounts.
        </div>
      ) : (
        <form className="ask-form" onSubmit={handleSubmit}>
          <label htmlFor="ask-question" className="sr-only">
            Ask a question about this match
          </label>
          <textarea
            id="ask-question"
            className="input ask-input"
            placeholder="Ask about the match…"
            value={question}
            maxLength={1000}
            onChange={(event) => setQuestion(event.target.value)}
            disabled={sending}
            rows={3}
          />
          <div className="row-between">
            <span className="section-subtitle">{question.length}/1000</span>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={sending || !question.trim()}
            >
              <Icon name="spark" size={16} />
              {sending ? 'Asking…' : 'Ask'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
