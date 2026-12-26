import { API_BASE_URL } from './config.js';

export class ApiError extends Error {
  constructor(status, message, code = 'API_ERROR', details = null, retryAfterSeconds = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function request(path, { method = 'GET', body = undefined, token = null } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiError(0, 'Network error. Check your connection and try again.', 'NETWORK_ERROR');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const retryHeader = res.headers.get('Retry-After');
    const retryAfterSeconds =
      retryHeader && Number.isFinite(Number(retryHeader))
        ? Number(retryHeader)
        : data?.details?.retryAfterSeconds ?? null;

    throw new ApiError(
      res.status,
      data?.error || `Request failed (${res.status})`,
      data?.code || 'API_ERROR',
      data?.details || null,
      retryAfterSeconds
    );
  }

  return data;
}

export const api = {
  // Auth
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/api/auth/me', { token }),

  // Matches & scoreboard
  listMatches: () => request('/api/matches'),
  getMatch: (matchId) => request(`/api/matches/${encodeURIComponent(matchId)}`),
  getBallsSince: (matchId, since = 0, limit = 200) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}&limit=${limit}`),
  simulateBall: (matchId, delivery, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
      method: 'POST',
      body: delivery ?? {},
      token,
    }),

  // Predictions & leaderboard
  submitPrediction: (matchId, payload, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
      method: 'POST',
      body: payload,
      token,
    }),
  getMyPrediction: (matchId, innings, over, token) =>
    request(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me?innings=${innings}&over=${over}`,
      { token }
    ),
  getLeaderboard: (matchId) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),

  // Grounded AI match Q&A
  askMatch: (matchId, question, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: { question },
      token,
    }),

  // Chat
  getChatHistory: (matchId, { before = null, limit = 50 } = {}) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) params.set('before', before);
    return request(`/api/matches/${encodeURIComponent(matchId)}/chat?${params.toString()}`);
  },
  sendChatMessage: (matchId, text, token) =>
    request(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: { text },
      token,
    }),
};
