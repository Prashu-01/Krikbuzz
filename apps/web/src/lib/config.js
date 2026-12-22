export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export function buildWsUrl(matchId, since = 0) {
  const configured = import.meta.env.VITE_WS_BASE_URL;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const base = configured || `${protocol}//${window.location.host}`;
  const params = new URLSearchParams({ matchId, since: String(since) });
  return `${base}/ws?${params.toString()}`;
}
