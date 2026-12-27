# Krikbuzz Live Architecture

Krikbuzz Live uses a React client and a JavaScript backend split into a REST API, a WebSocket hub, and independently runnable workers. PostgreSQL is the durable source of truth; Redis distributes events and maintains rate-limit counters.

## Application architecture

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    subgraph ClientLayer["Client"]
        Browser["Vite and React"]
    end
    subgraph ServiceLayer["Node.js services"]
        API["Express REST API"]
        Hub["WebSocket hub"]
        Sim["Match simulator"]
        Outbox["Outbox publisher"]
        AIWorker["AI commentary worker"]
    end
    subgraph DataLayer["Data stores"]
        Postgres[("PostgreSQL")]
        Redis[("Redis")]
    end
    subgraph ProviderLayer["External provider"]
        Gemini["Gemini API"]
    end

    Browser -->|"REST requests"| API
    Browser -->|"live event stream"| Hub
    API -->|"read and write match data"| Postgres
    API -->|"chat and Ask rate limits"| Redis
    API -->|"moderate chat and phrase answers"| Gemini
    Sim -->|"commit delivery and event"| Postgres
    Outbox -->|"load unpublished events"| Postgres
    Outbox -->|"publish match events"| Redis
    Hub -->|"subscribe to events"| Redis
    Hub -->|"replay balls after reconnect"| Postgres
    AIWorker -->|"load published ball events"| Postgres
    AIWorker -->|"generate commentary"| Gemini
    AIWorker -->|"save commentary and event"| Postgres
```

### Technology stack

Versions below are package declarations where available; the PostgreSQL server version is configured outside this repository.

| Layer | Technology | Version | Purpose |
|---|---|---|---|
| Web client | React | `^18.3.1` | Match centre and fan/admin UI |
| Web tooling | Vite | `^6.0.5` | Development server, proxy, and production build |
| API | Node.js, Express | Express `^4.21.2` | REST endpoints, authentication, health, and metrics |
| Realtime | `ws` and Redis client | `ws ^8.18.0`, Redis client `^4.7.0` | WebSocket fan-out backed by Redis Pub/Sub |
| Durable storage | PostgreSQL via `pg` | Client `^8.13.1` | Match history, scoreboard projection, users, predictions, chat, and outbox |
| Cache and coordination | Redis | Redis image `7-alpine` in local Compose | Pub/Sub, atomic rate-limit counters, and event distribution |
| AI provider | Google Gemini | Configured by `LLM_MODEL` | Moderation, grounded answer phrasing, and async commentary |

### Data storage and external services

PostgreSQL is authoritative. Ball records and outbox events are committed together; the scoreboard is also maintained as a current-state projection. The outbox publisher sends committed events to Redis Pub/Sub, and the WebSocket hub fans them out to connected browsers. On reconnect, the hub replays ball events from PostgreSQL. Redis is not the durable event store. Gemini is called by the API for chat moderation and Ask the Match, and by the separate AI worker for commentary. PostgreSQL is not included in the repository's Docker Compose file; that file provides optional local Redis only.

### Key architectural decisions

- Keep domain modules in one Node.js codebase, but run the API, WebSocket hub, simulator, outbox publisher, and AI commentary as separate processes.
- Use a transactional outbox to avoid publishing a ball event before its PostgreSQL transaction commits.
- Keep commentary generation asynchronous so provider latency or outages do not block scoring and delivery commits.

## Component relationships

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    subgraph PresentationLayer["Presentation"]
        cReact["React views and hooks"]
        cRoutes["Express route modules"]
        cSocket["WebSocket hub"]
    end
    subgraph BusinessLayer["Business logic"]
        cAuth["Authentication and roles"]
        cMatch["Match and scoring"]
        cPrediction["Predictions and leaderboard"]
        cChat["Chat moderation"]
        cAsk["Grounded Ask service"]
        cCommentary["Commentary worker"]
        cPublisher["Outbox publisher"]
    end
    subgraph DataAccessLayer["Data access"]
        cPg["PostgreSQL queries and transactions"]
        cRedis["Redis client and Pub/Sub"]
    end
    subgraph InfrastructureLayer["Cross-cutting infrastructure"]
        cMiddleware["Security, CORS, validation, errors"]
        cJwt["JWT and password hashing"]
        cLog["Structured logging and metrics"]
    end

    cReact -->|"HTTP API"| cRoutes
    cReact -->|"WebSocket"| cSocket
    cRoutes -->|"authorize"| cAuth
    cRoutes -->|"score deliveries"| cMatch
    cRoutes -->|"submit and read"| cPrediction
    cRoutes -->|"check messages"| cChat
    cRoutes -->|"answer supported questions"| cAsk
    cMatch -->|"write match state and outbox"| cPg
    cPrediction -->|"read and score"| cPg
    cChat -->|"rate limit and persist"| cRedis
    cChat -->|"persist accepted messages"| cPg
    cAsk -->|"load authoritative facts"| cPg
    cCommentary -->|"load ball jobs and save text"| cPg
    cPublisher -->|"read and mark published"| cPg
    cPublisher -->|"publish event payloads"| cRedis
    cSocket -->|"subscribe"| cRedis
    cSocket -->|"replay missing balls"| cPg
    cAuth -->|"sign and verify tokens"| cJwt
    cMiddleware -.->|"wrap requests"| cRoutes
    cLog -.->|"observe requests and workers"| cRoutes
```

The API route modules coordinate validation, authorization, domain operations, and persistence. PostgreSQL access is performed through shared query/transaction helpers rather than a separate ORM repository layer. The WebSocket hub uses Redis for live delivery and PostgreSQL for recovery. Gemini calls are made through the shared AI adapter described in the README's AI usage log.

### Component inventory

| Component | Layer | Type | Responsibility |
|---|---|---|---|
| React views and hooks | Presentation | SPA | Match, prediction, leaderboard, chat, and Ask UI |
| Express route modules | Presentation | REST routes | Auth, matches, predictions, chat, and AI endpoints |
| WebSocket hub | Presentation | Realtime gateway | Subscribe to events, replay missing balls, deliver events |
| Authentication and roles | Business logic | Middleware/service | Fan/admin identity and authorization |
| Match and scoring | Business logic | Domain module | Validate delivery, update match state, append ball and outbox event |
| Predictions and leaderboard | Business logic | Domain module | Lock predictions to current over, score completed overs |
| Chat moderation | Business logic | Domain module | Moderate before persistence; Gemini with basic fallback |
| Grounded Ask service | Business logic | Domain module | Classify supported questions and load authoritative facts |
| Commentary worker | Business logic | Background worker | Generate commentary and enqueue a commentary event |
| Outbox publisher | Business logic | Background worker | Publish committed events to Redis in order |
| PostgreSQL queries and transactions | Data access | Database helper | Durable reads, writes, transaction boundaries |
| Redis client and Pub/Sub | Data access | Infrastructure adapter | Rate-limit counters and inter-process event distribution |
| Security, CORS, validation, errors | Cross-cutting | Express middleware | HTTP security headers, origin policy, request parsing, errors |
| JWT and password hashing | Cross-cutting | Auth infrastructure | Token signing and bcrypt password verification |
| Structured logging and metrics | Cross-cutting | Observability | Request IDs, service logs, health and performance counters |

## Data model

| Entity | Key fields and constraints | Relationships and role |
|---|---|---|
| `users` | `id`, unique case-insensitive `email`, `role` (`fan` or `admin`), `password_hash` | Owns predictions and chat messages |
| `matches` | `id`, `status`, teams, `current_innings`, monotonically increasing `last_seq` | Parent for innings, scoreboard, balls, predictions, chat, commentary, and outbox records |
| `innings` | `match_id`, `innings_number`, batting/bowling teams, status; unique per match and innings number | Groups deliveries for an innings |
| `players` | `id`, name, team | Referenced by current batting/bowling slots and ball participants |
| `match_state` | One row per `match_id`; runs, wickets, legal balls, current over, player slots | Current scoreboard projection; updated with delivery commits |
| `balls` | Immutable delivery facts; unique `(match_id, seq)`; innings/over/ball, runs, extras, wicket, legality | Durable delivery history; replay and over aggregation source |
| `predictions` | User, match, innings, over, bucket, points/status; unique `(user_id, match_id, innings, over)` | Fan prediction for an over; points assigned when the over completes |
| `prediction_over_results` | Runs and result bucket; primary key `(match_id, innings, over)` | Idempotency record for scoring one completed over |
| `chat_messages` | Message text, user, match, timestamp | Persistent fan chat history |
| `commentaries` | Match, `ball_seq`, text, status, retry metadata; unique `(match_id, ball_seq)` | Async AI commentary logically linked to a delivery |
| `outbox_events` | Event type, JSON payload, match, nullable sequence, attempts, publication status | Reliable handoff from database transactions to Redis Pub/Sub |

Key relationships:

- A match has innings, balls, predictions, messages, commentaries, and outbox events. Deleting a match cascades to its dependent rows.
- `match_state` is a one-to-one current projection of a match; `balls` remains the history.
- Each prediction belongs to one user and one match/over. `prediction_over_results` has one result per match innings and over.
- A commentary row refers to its ball by `(match_id, ball_seq)` and has a uniqueness constraint; the schema does not declare this pair as a foreign key to `balls`.
- `outbox_events.seq` is nullable because chat events do not consume a ball sequence number. The `event_type` and payload describe each event.

## Trade-offs and limitations

| Decision | Benefit | Cost or limitation |
|---|---|---|
| PostgreSQL as source of truth plus a `match_state` projection | Fast current scoreboard reads while retaining a replayable delivery history | Delivery writes must update projection, history, and outbox atomically |
| Transactional outbox plus Redis Pub/Sub | Avoids losing committed events between a database write and publish; low-latency fan-out | Delivery is at-least-once, so consumers must tolerate duplicates; Pub/Sub itself is ephemeral |
| Separate worker processes in a modular monolith | Process failures and responsibilities are isolated without a distributed service architecture | Each process needs configuration, monitoring, and deployment; the outbox and AI workers depend on their shared stores |
| Async AI commentary | Provider latency does not block scoring | Commentary can arrive late or remain unavailable during provider outages; retries are bounded by backoff |
| Gemini chat moderation with local basic fallback | Keeps chat usable during provider outages | The basic word-pattern rules are less contextual and can miss nuanced abuse or reject benign language |
| Redis-backed rate limiting | Atomic shared counters across API instances | Chat and Ask are unavailable when Redis rate limiting cannot be reached |
| Supported-intent Ask rather than open-ended match Q&A | Grounds responses in match facts and limits unsupported claims | Only recognized question types are answered; new question types require implementation |
| Built-in demo simulator | Makes the demo reproducible without a live-data vendor | It is not a real cricket feed and should not be represented as one |

## Operational and repository security notes

`/api/health/ready` checks configured dependencies and AI configuration; the AI commentary worker must be started separately when AI commentary is wanted. A running API can still accept chat with basic moderation if Gemini is unavailable, but the readiness endpoint can report degraded status if AI is enabled and misconfigured.

Keep local `.env` files, API/database/Redis credentials, JWT signing secrets, private keys, certificates, production database exports, and sensitive logs out of the repository. Keep safe placeholders in `.env.example`; developer-local `.env` files should remain untracked and should not be shared.
