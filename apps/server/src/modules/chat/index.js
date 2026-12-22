/**
 * Chat module boundary (Step 6)
 * Endpoints: POST /api/matches/:id/chat, GET /api/matches/:id/chat?before=
 * Rules: Redis rate limit (5 msgs / 10s -> 429), pre-persist moderation (422 abuse, 503 outage).
 */
export const moduleName = 'chat';
