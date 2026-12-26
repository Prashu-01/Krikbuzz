# Krikbuzz Live — Real-Time Cricket Match Centre

Modular monolith built with **JavaScript (ESM)**, **Vite + React**, **Express.js**, **WebSockets (`ws`)**, **PostgreSQL (`pg`)**, and **Redis** (Redis Cloud or local Docker Redis).

> AI commentary, grounded Ask the Match, and optional LLM chat moderation are implemented in `apps/server/src/modules/ai/`.

## Architecture & Conventions

- **Workspaces**
  - `apps/server`: Express REST API, WebSocket hub, Simulator worker, Outbox publisher worker, and AI worker entrypoint.
  - `apps/web`: Mobile-first Vite + React frontend.
- **Module boundaries (`apps/server/src/modules/`)**
  - `auth`, `matches`, `scoring`, `predictions`, `chat`, `realtime`, `ai`
- **Numbering convention**
  - **1-based** numbering everywhere: `over: 1` is the 1st over, `ball: 1` is the 1st legal ball of that over.
  - `seq` is a monotonically increasing delivery sequence number per match (`UNIQUE (match_id, seq)`). Wides/no-balls increment `seq` but **do not** increment `legal_balls`.
- **Source of truth**
  - PostgreSQL is the durable source of truth. Redis is used only for Pub/Sub fan-out, rate limiting, and optional caching.

## Step 0 Setup

1. Install dependencies from the repo root:
   ```bash
   npm install
   ```
2. Configure environment variables in `apps/server/.env` (created from `apps/server/.env.example`):
   - Set `DATABASE_URL` to your running PostgreSQL Docker container.
   - Set `REDIS_URL` to your **Redis Cloud** URL (use `rediss://...` if TLS is enabled) — or run a local Redis container with:
     ```bash
     docker compose --profile local-redis up -d
     ```
     and set `REDIS_URL=redis://localhost:6379`.
3. Optionally configure `apps/web/.env` from `apps/web/.env.example` (defaults proxy `/api` and `/ws` in dev).
4. Start services (separate terminals):
   ```bash
   npm run dev:server
   npm run dev:web
   ```
5. Verify health check:
   - `GET http://localhost:4000/api/health`
   - `GET http://localhost:4000/api/health/ready` (checks PostgreSQL and Redis connectivity)

## Step 7 AI Features

Set `AI_ENABLED=true`, `LLM_PROVIDER=gemini`, `LLM_API_KEY`, `LLM_MODEL`, and
`LLM_TIMEOUT_MS` in `apps/server/.env`. Apply database migrations with `npm run db:migrate`.
Run the AI worker in its own terminal with `npm run dev:ai`; it processes published ball
outbox events asynchronously and writes commentary events back to the outbox. Gemini
timeouts/provider failures are retried with backoff and do not block ball commits.

With AI enabled, `POST /api/matches/:id/ask` accepts
`{"question":"What is the current score?"}` from an authenticated fan. It only answers
supported questions when authoritative match facts are available; unsupported or
ungrounded answers return: `I can't answer that from the available match data.` Chat
moderation switches to Gemini as well; provider failures return `503` before a message
is persisted. With AI disabled, Ask the Match is unavailable and chat retains its local
basic moderation behavior.

In the web app, the **Ask** tab sends fan questions to the grounded endpoint and shows
the answer or a clear unavailable/rate-limit message. The **Chat** tab explains that
messages are reviewed before posting and displays moderation rejection or provider
outage errors without adding rejected messages to the conversation.
