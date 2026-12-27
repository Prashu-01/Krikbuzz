# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre built as a JavaScript modular monolith with separately runnable API, WebSocket, and background worker processes.

## Features and status

| Feature | Status | Notes |
|---|---|---|
| Match centre and live scoreboard | Implemented | REST snapshot plus WebSocket delivery updates and replay from PostgreSQL |
| Demo match simulator | Implemented | Generates India vs Australia demo deliveries; it is not an external live-score feed |
| Fan accounts and roles | Implemented | Signup creates fan accounts; seeded admin can simulate deliveries |
| Over predictions and leaderboard | Implemented | One prediction per fan per over; exact bucket earns 10 points, adjacent bucket earns 3 |
| Fan chat | Implemented | Persistent history, WebSocket updates, and Redis rate limiting |
| Chat moderation | Implemented | Gemini moderation when enabled; falls back to the existing basic rules if Gemini is unavailable |
| Ask the Match | Implemented | Authenticated fans can ask supported questions grounded in match data; unsupported questions are declined |
| AI commentary | Implemented | Separate worker generates delivery commentary asynchronously and retries provider failures |
| Health and metrics | Implemented | API health/readiness endpoints and metrics endpoint |

The current match source is the built-in simulator and seeded demo data. No third-party cricket data provider is configured in this repository.

## Requirements

- Node.js and npm (npm workspaces are used).
- PostgreSQL reachable by the server.
- Redis reachable by the server and workers. A local Redis container is provided by `docker-compose.yml`; PostgreSQL is not.
- Optional: Gemini API key to use Ask the Match and AI commentary. Chat moderation still operates through basic moderation if Gemini is unavailable.

## Setup

From the repository root, copy the examples and install dependencies:

```powershell
Copy-Item apps/server/.env.example apps/server/.env
Copy-Item apps/web/.env.example apps/web/.env
npm install
```

Create a PostgreSQL database (the default example name is `krikbuzz`) and set `DATABASE_URL` in `apps/server/.env`. Start local Redis if you are not using Redis Cloud:

```powershell
docker compose --profile local-redis up -d
```

The compose file starts Redis only. Then review [apps/server/.env.example](apps/server/.env.example) and set the values appropriate for your environment. At minimum configure `DATABASE_URL` and `REDIS_URL`; replace the development `JWT_SECRET` before any shared or deployed use. If you do not have a Gemini key, set `AI_ENABLED=false` to disable Ask and AI commentary. With AI enabled and no valid key, chat moderation falls back to basic rules, but readiness reports AI as misconfigured.

Apply migrations and create the demo match and optional development admin:

```powershell
npm run db:migrate
npm run db:seed
```

Run each process in a separate terminal:

```powershell
npm run dev:server
npm run dev:ws
npm run dev:outbox
npm run dev:simulator
npm run dev:web
```

When AI is enabled and its provider is configured, start the commentary worker too:

```powershell
npm run dev:ai
```

The web development server is at `http://localhost:5173`. The Vite proxy forwards `/api` to port `4000` and `/ws` to port `4001`. Check service readiness at `http://localhost:4000/api/health/ready`; `/api/health` is a liveness endpoint and `/api/metrics` exposes operational metrics.

### Environment files

The checked-in [server example](apps/server/.env.example) is the configuration reference. It contains placeholders and development defaults, not real credentials. The [web example](apps/web/.env.example) leaves `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` blank so local development uses the Vite proxy.

| Variable | Purpose |
|---|---|
| `DATABASE_URL`, `DATABASE_SSL`, `DATABASE_POOL_MAX` | PostgreSQL connection and pool |
| `REDIS_URL` | Redis connection for Pub/Sub and rate limiting |
| `PORT`, `WS_PORT`, `CORS_ORIGINS` | API, WebSocket, and browser-origin configuration |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Signed access tokens; use a strong unique secret outside local development |
| `AI_ENABLED` | Enables Ask the Match, Gemini chat moderation, and the AI commentary worker |
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_TIMEOUT_MS` | Gemini provider configuration |
| `SIMULATOR_MATCH_ID`, `SIMULATOR_INTERVAL_MS` | Demo match simulator settings |
| `OUTBOX_POLL_INTERVAL_MS`, `OUTBOX_BATCH_SIZE` | Event publisher polling settings |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PASSWORD` | Optional admin account values used by the database seed script |

See the example files for defaults and comments. Never put real secrets in an example file.

## Test logins

| Account | Local development credentials | How to obtain |
|---|---|---|
| Admin | `admin@krikbuzz.local` / `admin12345` | Created by `npm run db:seed` only in non-production when no `SEED_ADMIN_PASSWORD` is set and that email does not already exist |
| Fan | No shared seeded fan account | Register through the app; public signup always assigns the `fan` role |

The default admin password is for local testing only. Do not use it for a demo exposed to the internet or for production. Set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, and a strong `SEED_ADMIN_PASSWORD` before the first seed in a shared environment. Signup cannot grant admin privileges.

## Tests and build

```powershell
npm run test:server
npm run test:system
npm run build:web
```

The server test suite includes unit and integration/system coverage. The system tests need the configured PostgreSQL and Redis services. The web build checks the Vite production bundle.

## AI usage log

This is an inventory of AI integration points, not per-request billing or usage telemetry. The application does not intentionally log prompt or response bodies; the prompt inputs below are sent to the configured Gemini provider when the feature is used.

| Feature | When it calls Gemini | Data provided | Failure behavior |
|---|---|---|---|
| Ask the Match | An authenticated fan submits a supported question while `AI_ENABLED=true` | Fan question and authoritative match facts retrieved from PostgreSQL | Returns a clear unavailable error if the provider fails; unsupported or ungrounded answers are declined |
| Chat moderation | A fan submits a chat message while `AI_ENABLED=true` | The message text being moderated | On provider failure, logs the fallback and applies the local basic moderation rules before storage; if basic moderation is unavailable, the message is not posted |
| Ball commentary | The AI worker processes a published ball event | Delivery details such as innings, over, batter, bowler, runs, wicket, and score | Commentary is retried with backoff; ball commits do not wait for AI commentary |

`npm run dev:ai` runs only the asynchronous commentary worker. Ask and Gemini chat moderation are handled by the API process and do not require that worker to be running. Gemini availability is still required for AI-generated responses; chat moderation falls back to basic rules if Gemini cannot be reached.

## Repository hygiene

Do not commit `.env` files, API keys, JWT secrets, database or Redis credentials, private keys/certificates, production data exports, or logs containing sensitive data. The local `.env` files should remain untracked; `.env.example` files should contain only safe placeholders. Review deployment and provider settings before sharing the repository.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for the application and component diagrams, data model, and architectural trade-offs.
