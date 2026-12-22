# Krikbuzz Live — Real-Time Cricket Match Centre

Modular monolith built with **JavaScript (ESM)**, **Vite + React**, **Express.js**, **WebSockets (`ws`)**, **PostgreSQL (`pg`)**, and **Redis** (Redis Cloud or local Docker Redis).

> AI features (commentary worker, Ask the Match, LLM chat moderation) are intentionally deferred and isolated under `apps/server/src/modules/ai/`.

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
