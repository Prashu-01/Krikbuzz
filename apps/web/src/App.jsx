import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { useMatchStream } from './lib/useMatchStream.js';
import { Icon } from './components/Icons.jsx';
import { ConnectionBanner } from './components/ConnectionBanner.jsx';
import { ScoreboardCard } from './components/ScoreboardCard.jsx';
import { MatchDiscoveryView } from './components/MatchDiscoveryView.jsx';
import { CommentaryFeed } from './components/CommentaryFeed.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { LeaderboardPanel } from './components/LeaderboardPanel.jsx';
import { ChatPanel } from './components/ChatPanel.jsx';
import { AuthView, ProfileView } from './components/AuthView.jsx';
import { AdminSimulatorView } from './components/AdminSimulatorView.jsx';
import { AskMatchView } from './components/AskMatchView.jsx';

const TOKEN_STORAGE_KEY = 'krikbuzz_auth_token';

const MATCH_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'commentary', label: 'Commentary' },
  { id: 'predict', label: 'Predict' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

function userInitials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function App() {
  // Auth state
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || null);
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState('login');

  // Navigation state: 'matches' | 'match' | 'auth' | 'profile' | 'admin'
  const [view, setView] = useState('match');
  const [matchTab, setMatchTab] = useState('overview');

  // Matches & active match state
  const [matches, setMatches] = useState([]);
  const [matchesLoading, setMatchesLoading] = useState(true);
  const [matchesError, setMatchesError] = useState(null);
  const [activeMatchId, setActiveMatchId] = useState('demo');
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [matchError, setMatchError] = useState(null);

  // Leaderboard state
  const [leaderboard, setLeaderboard] = useState([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState(null);

  // Chat state
  const [chatMessages, setChatMessages] = useState([]);
  const [chatNextCursor, setChatNextCursor] = useState(null);
  const [chatLoadingMore, setChatLoadingMore] = useState(false);

  // Hydrate authenticated user from stored Bearer token
  useEffect(() => {
    if (!token) {
      setUser(null);
      return;
    }
    let active = true;
    api
      .me(token)
      .then((data) => {
        if (active) setUser(data.user);
      })
      .catch(() => {
        if (!active) return;
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken(null);
        setUser(null);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const loadMatches = useCallback(async () => {
    setMatchesLoading(true);
    setMatchesError(null);
    try {
      const data = await api.listMatches();
      setMatches(data.matches || []);
    } catch (err) {
      setMatchesError(err.message || 'Could not load matches.');
    } finally {
      setMatchesLoading(false);
    }
  }, []);

  const loadLeaderboard = useCallback(async (matchId) => {
    if (!matchId) return;
    setLbLoading(true);
    setLbError(null);
    try {
      const data = await api.getLeaderboard(matchId);
      setLeaderboard(data.leaderboard || []);
    } catch (err) {
      setLbError(err.message || 'Could not load leaderboard.');
    } finally {
      setLbLoading(false);
    }
  }, []);

  const loadInitialMatchData = useCallback(
    async (matchId) => {
      setMatchError(null);
      try {
        const [matchData, ballsData, chatData] = await Promise.all([
          api.getMatch(matchId),
          api.getBallsSince(matchId, 0, 200),
          api.getChatHistory(matchId, { limit: 50 }),
        ]);
        setMatch(matchData);
        setBalls(ballsData.balls || []);
        setChatMessages(chatData.messages || []);
        setChatNextCursor(chatData.nextCursor || null);
        loadLeaderboard(matchId);
      } catch (err) {
        setMatchError(err.message || 'Could not load match details.');
      }
    },
    [loadLeaderboard]
  );

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  useEffect(() => {
    loadInitialMatchData(activeMatchId);
  }, [activeMatchId, loadInitialMatchData]);

  // Realtime WebSocket handlers
  const handleLiveBall = useCallback((ball) => {
    setBalls((prev) => {
      if (prev.some((b) => b.seq === ball.seq)) return prev;
      const next = [...prev, ball];
      next.sort((a, b) => a.seq - b.seq);
      return next;
    });
    if (ball.score) {
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              innings: ball.innings ?? prev.innings,
              score: ball.score,
              lastSeq: Math.max(prev.lastSeq ?? 0, ball.seq),
            }
          : prev
      );
      setMatches((prev) =>
        prev.map((m) =>
          m.id === ball.matchId
            ? {
                ...m,
                innings: ball.innings ?? m.innings,
                score: ball.score,
                lastSeq: Math.max(m.lastSeq ?? 0, ball.seq),
              }
            : m
        )
      );
    }
  }, []);

  const handleLiveChat = useCallback((message) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message];
    });
  }, []);

  const handleLiveLeaderboard = useCallback((event) => {
    if (Array.isArray(event.leaderboard)) {
      setLeaderboard(event.leaderboard);
    } else {
      loadLeaderboard(activeMatchId);
    }
  }, [activeMatchId, loadLeaderboard]);

  const handleLiveCommentary = useCallback((event) => {
    if (
      event.matchId !== activeMatchId ||
      !Number.isInteger(event.ballSeq) ||
      typeof event.text !== 'string'
    ) {
      return;
    }
    setBalls((prev) =>
      prev.map((ball) =>
        ball.seq === event.ballSeq ? { ...ball, commentary: event.text } : ball
      )
    );
  }, [activeMatchId]);

  const stream = useMatchStream(activeMatchId, {
    initialSince: 0,
    onBall: handleLiveBall,
    onChat: handleLiveChat,
    onLeaderboard: handleLiveLeaderboard,
    onCommentary: handleLiveCommentary,
  });

  // Ensure initial REST balls don't duplicate when stream replays
  useEffect(() => {
    for (const ball of balls) {
      stream.seedSeenSeq(ball.seq);
    }
  }, [balls.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSendChat = useCallback(
    async (text) => {
      const data = await api.sendChatMessage(activeMatchId, text, token);
      if (data?.message) {
        handleLiveChat(data.message);
      }
    },
    [activeMatchId, token, handleLiveChat]
  );

  const handleLoadOlderChat = useCallback(async () => {
    if (!chatNextCursor || chatLoadingMore) return;
    setChatLoadingMore(true);
    try {
      const data = await api.getChatHistory(activeMatchId, {
        before: chatNextCursor,
        limit: 50,
      });
      setChatMessages((prev) => {
        const existing = new Set(prev.map((m) => m.id));
        const older = (data.messages || []).filter((m) => !existing.has(m.id));
        return [...older, ...prev];
      });
      setChatNextCursor(data.nextCursor || null);
    } finally {
      setChatLoadingMore(false);
    }
  }, [activeMatchId, chatNextCursor, chatLoadingMore]);

  function openMatchTab(tab) {
    setMatchTab(tab);
    setView('match');
  }

  function handleAuthSuccess(newToken, newUser) {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
    setView('match');
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setView('match');
  }

  const myLbIndex = user ? leaderboard.findIndex((row) => row.userId === user.id) : -1;
  const myLbEntry = myLbIndex >= 0 ? leaderboard[myLbIndex] : null;
  const myRank = myLbIndex >= 0 ? myLbIndex + 1 : null;

  return (
    <div className="app-layout">
      {/* Desktop Sidebar */}
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="cricket" size={18} />
          </span>
          <span className="sidebar-brand-name">Krikbuzz Live</span>
        </div>

        <nav className="sidebar-nav">
          <button
            type="button"
            className={`sidebar-link ${view === 'matches' ? 'is-active' : ''}`}
            onClick={() => setView('matches')}
          >
            <Icon name="list" size={17} />
            Matches
          </button>
          <button
            type="button"
            className={`sidebar-link ${view === 'match' && (matchTab === 'overview' || matchTab === 'commentary') ? 'is-active' : ''}`}
            onClick={() => openMatchTab('overview')}
          >
            <Icon name="cricket" size={17} />
            Live Match
          </button>
          <button
            type="button"
            className={`sidebar-link ${view === 'match' && matchTab === 'predict' ? 'is-active' : ''}`}
            onClick={() => openMatchTab('predict')}
          >
            <Icon name="bolt" size={17} />
            Predictions
          </button>
          <button
            type="button"
            className={`sidebar-link ${view === 'match' && matchTab === 'leaderboard' ? 'is-active' : ''}`}
            onClick={() => openMatchTab('leaderboard')}
          >
            <Icon name="trophy" size={17} />
            Leaderboard
          </button>
          <button
            type="button"
            className={`sidebar-link ${view === 'match' && matchTab === 'chat' ? 'is-active' : ''}`}
            onClick={() => openMatchTab('chat')}
          >
            <Icon name="chat" size={17} />
            Fan Chat
          </button>
          <button
            type="button"
            className={`sidebar-link ${view === 'match' && matchTab === 'ask' ? 'is-active' : ''}`}
            onClick={() => openMatchTab('ask')}
          >
            <Icon name="spark" size={17} />
            Ask the Match
          </button>
          {user?.role === 'admin' && (
            <button
              type="button"
              className={`sidebar-link ${view === 'admin' ? 'is-active' : ''}`}
              onClick={() => setView('admin')}
            >
              <Icon name="sliders" size={17} />
              Admin Simulator
            </button>
          )}
        </nav>

        <div className="sidebar-footer">
          {user ? (
            <button
              type="button"
              className={`sidebar-link ${view === 'profile' ? 'is-active' : ''}`}
              onClick={() => setView('profile')}
            >
              <span className="avatar" aria-hidden="true">
                {userInitials(user.name)}
              </span>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)' }}>
                  {user.name}
                </div>
                <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>
                  {myLbEntry ? `${myLbEntry.points} pts · #${myRank}` : user.role}
                </div>
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                setAuthMode('login');
                setView('auth');
              }}
            >
              Log In / Sign Up
            </button>
          )}
        </div>
      </aside>

      {/* Main Wrapper */}
      <div className="content-wrapper">
        <header className="topbar">
          <div className="topbar-left">
            {view === 'match' ? (
              <button
                type="button"
                className="btn btn-ghost"
                aria-label="Back to matches"
                onClick={() => setView('matches')}
              >
                <Icon name="back" size={18} />
              </button>
            ) : (
              <span className="brand-mark" aria-hidden="true">
                <Icon name="cricket" size={16} />
              </span>
            )}
            <h1 className="topbar-title">
              {view === 'matches'
                ? 'Krikbuzz Live'
                : view === 'admin'
                  ? 'Admin Simulator'
                  : view === 'profile'
                    ? 'Profile'
                    : view === 'auth'
                      ? authMode === 'signup'
                        ? 'Sign Up'
                        : 'Log In'
                      : match
                        ? `${match.teams[0]} vs ${match.teams[1]}`
                        : 'Match Centre'}
            </h1>
          </div>

          <div className="topbar-right">
            {match && (
              <span className="badge badge-live tabular">
                {match.score?.runs ?? 0}/{match.score?.wickets ?? 0}
              </span>
            )}
            {user ? (
              <button
                type="button"
                className="avatar"
                aria-label="Open profile"
                onClick={() => setView('profile')}
                style={{ cursor: 'pointer' }}
              >
                {userInitials(user.name)}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setAuthMode('login');
                  setView('auth');
                }}
              >
                Log In
              </button>
            )}
          </div>
        </header>

        <main className="main-area">
          {view === 'matches' && (
            <MatchDiscoveryView
              matches={matches}
              loading={matchesLoading}
              error={matchesError}
              onRetry={loadMatches}
              onSelectMatch={(id) => {
                setActiveMatchId(id);
                setView('match');
                setMatchTab('overview');
              }}
              onNavigate={(tab) => openMatchTab(tab)}
            />
          )}

          {view === 'auth' && (
            <AuthView
              mode={authMode}
              onSwitchMode={setAuthMode}
              onSuccess={handleAuthSuccess}
              onCancel={() => setView('match')}
            />
          )}

          {view === 'profile' && user && (
            <ProfileView
              user={user}
              leaderboardEntry={myLbEntry}
              rank={myRank}
              onBackToMatch={() => setView('match')}
              onLogout={handleLogout}
            />
          )}

          {view === 'admin' && user?.role === 'admin' && (
            <AdminSimulatorView
              match={match}
              balls={balls}
              token={token}
              onSimulated={(res) => {
                if (res?.ball) {
                  handleLiveBall({ ...res.ball, score: res.score });
                }
              }}
              onViewMatch={() => setView('match')}
            />
          )}

          {view === 'match' && (
            <div className="stack-lg">
              {matchError && (
                <div className="alert alert-error" role="alert">
                  <span>{matchError}</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => loadInitialMatchData(activeMatchId)}
                  >
                    Retry
                  </button>
                </div>
              )}

              <ConnectionBanner
                status={stream.status}
                lastSeq={stream.lastSeq}
                reconnectAttempt={stream.reconnectAttempt}
                onRetry={stream.reconnectNow}
              />

              <div className="tabs" role="tablist" aria-label="Match centre sections">
                {MATCH_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={matchTab === tab.id}
                    className={`tab-btn ${matchTab === tab.id ? 'is-active' : ''}`}
                    onClick={() => setMatchTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {matchTab === 'overview' && (
                <div className="match-grid">
                  <div className="stack-lg">
                    <ScoreboardCard match={match} recentBalls={balls} />
                    <section className="stack-sm">
                      <div className="row-between">
                        <h2 className="card-title">Recent Commentary</h2>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setMatchTab('commentary')}
                        >
                          Full Feed
                        </button>
                      </div>
                      <CommentaryFeed balls={balls} maxOvers={2} />
                    </section>
                  </div>
                  <div className="stack-lg">
                    <PredictionsPanel
                      match={match}
                      user={user}
                      token={token}
                      onRequireAuth={() => {
                        setAuthMode('login');
                        setView('auth');
                      }}
                    />
                    <LeaderboardPanel
                      entries={leaderboard.slice(0, 5)}
                      currentUserId={user?.id}
                      loading={lbLoading}
                      error={lbError}
                    />
                  </div>
                </div>
              )}

              {matchTab === 'commentary' && (
                <div className="stack-lg">
                  <ScoreboardCard match={match} recentBalls={balls} />
                  <CommentaryFeed balls={balls} />
                </div>
              )}

              {matchTab === 'predict' && (
                <div className="match-grid">
                  <PredictionsPanel
                    match={match}
                    user={user}
                    token={token}
                    onRequireAuth={() => {
                      setAuthMode('login');
                      setView('auth');
                    }}
                  />
                  <LeaderboardPanel
                    entries={leaderboard.slice(0, 5)}
                    currentUserId={user?.id}
                    loading={lbLoading}
                    error={lbError}
                  />
                </div>
              )}

              {matchTab === 'leaderboard' && (
                <LeaderboardPanel
                  entries={leaderboard}
                  currentUserId={user?.id}
                  loading={lbLoading}
                  error={lbError}
                  onRetry={() => loadLeaderboard(activeMatchId)}
                />
              )}

              {matchTab === 'chat' && (
                <ChatPanel
                  messages={chatMessages}
                  hasMore={Boolean(chatNextCursor)}
                  loadingMore={chatLoadingMore}
                  onLoadOlder={handleLoadOlderChat}
                  onSend={handleSendChat}
                  user={user}
                  wsStatus={stream.status}
                  onRequireAuth={() => {
                    setAuthMode('login');
                    setView('auth');
                  }}
                />
              )}

              {matchTab === 'ask' && (
                <AskMatchView
                  matchId={activeMatchId}
                  token={token}
                  user={user}
                  onRequireAuth={() => {
                    setAuthMode('login');
                    setView('auth');
                  }}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="bottom-nav" aria-label="Bottom navigation">
        <button
          type="button"
          className={`bottom-nav-btn ${view === 'matches' ? 'is-active' : ''}`}
          onClick={() => setView('matches')}
        >
          <Icon name="list" size={18} />
          <span>Matches</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${view === 'match' && (matchTab === 'overview' || matchTab === 'commentary') ? 'is-active' : ''}`}
          onClick={() => openMatchTab('overview')}
        >
          <Icon name="cricket" size={18} />
          <span>Live</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${view === 'match' && matchTab === 'predict' ? 'is-active' : ''}`}
          onClick={() => openMatchTab('predict')}
        >
          <Icon name="bolt" size={18} />
          <span>Predict</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${view === 'match' && matchTab === 'chat' ? 'is-active' : ''}`}
          onClick={() => openMatchTab('chat')}
        >
          <Icon name="chat" size={18} />
          <span>Chat</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${view === 'match' && matchTab === 'leaderboard' ? 'is-active' : ''}`}
          onClick={() => openMatchTab('leaderboard')}
        >
          <Icon name="trophy" size={18} />
          <span>Ranks</span>
        </button>
      </nav>
    </div>
  );
}
