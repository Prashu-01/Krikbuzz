# Architecture Diagram

Krikbuzz Live is a React client backed by a Node.js API, a separate WebSocket hub, and independent background workers. PostgreSQL is the durable source of truth and Redis handles event distribution and rate limiting.

## Application Architecture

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

### Technology Stack Summary

| Layer | Technology | Version | Purpose |
|---|---|---|---|
| Web client | React | `^18.3.1` | Match centre and fan/admin UI |
| Web tooling | Vite | `^6.0.5` | Development server and production build |
| API | Node.js, Express | Express `^4.21.2` | REST endpoints, auth, health, and metrics |
| Realtime | `ws`, Redis client | `^8.18.0`, `^4.7.0` | WebSocket gateway and Pub/Sub |
| Data | PostgreSQL, `pg` | Server version external; client `^8.13.1` | Durable application data |
| Cache and event bus | Redis | Local Compose image `7-alpine` | Pub/Sub and atomic rate limits |
| AI | Google Gemini | Configured by `LLM_MODEL` | Chat moderation, Ask phrasing, and commentary |

### Data Storage & External Services

PostgreSQL stores the current scoreboard, immutable delivery history, and transactional outbox. Redis distributes published events and tracks rate limits. The WebSocket hub uses PostgreSQL to replay balls after reconnect. The API calls Gemini for moderation and Ask the Match; a separate worker calls Gemini for async commentary. The local Compose file supplies Redis only, not PostgreSQL.

### Key Architectural Decisions

- PostgreSQL is authoritative; Redis Pub/Sub is a low-latency, non-durable delivery path.
- Delivery changes and outbox events share a database transaction; publishing is at-least-once.
- AI commentary is asynchronous so it does not block ball scoring.

## Component Relationships

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    subgraph PresentationLayer["Presentation"]
        cReact["React views and hooks"]
        cRoutes["Express route modules"]
        cSocket["WebSocket hub"]
    end
    subgraph BusinessLayer["Business Logic"]
        cAuth["Authentication and roles"]
        cMatch["Match and scoring"]
        cPrediction["Predictions and leaderboard"]
        cChat["Chat moderation"]
        cAsk["Grounded Ask service"]
        cCommentary["Commentary worker"]
        cPublisher["Outbox publisher"]
    end
    subgraph DataAccessLayer["Data Access"]
        cPg["PostgreSQL query helpers"]
        cRedis["Redis client"]
    end
    subgraph InfraLayer["Infrastructure"]
        cMiddleware["Security and request middleware"]
        cJwt["JWT and password hashing"]
        cLog["Structured logging and metrics"]
    end

    cReact -->|"HTTP API"| cRoutes
    cReact -->|"WebSocket"| cSocket
    cRoutes -->|"authorize"| cAuth
    cRoutes -->|"score deliveries"| cMatch
    cRoutes -->|"submit and read"| cPrediction
    cRoutes -->|"moderate before save"| cChat
    cRoutes -->|"answer supported questions"| cAsk
    cMatch -->|"write state and outbox"| cPg
    cPrediction -->|"read and score"| cPg
    cChat -->|"rate limit"| cRedis
    cChat -->|"save accepted messages"| cPg
    cAsk -->|"load authoritative facts"| cPg
    cCommentary -->|"load jobs and save results"| cPg
    cPublisher -->|"read and mark events"| cPg
    cPublisher -->|"publish event payloads"| cRedis
    cSocket -->|"subscribe"| cRedis
    cSocket -->|"replay missing balls"| cPg
    cAuth -->|"sign and verify"| cJwt
    cMiddleware -.->|"wrap requests"| cRoutes
    cLog -.->|"observe requests and workers"| cRoutes
```

### Component Inventory

| Component | Layer | Type | Responsibility |
|---|---|---|---|
| React views and hooks | Presentation | SPA | Match, chat, prediction, leaderboard, and Ask UI |
| Express route modules | Presentation | REST routes | Validate and dispatch auth, match, prediction, chat, and AI requests |
| WebSocket hub | Presentation | Realtime gateway | Redis fan-out and PostgreSQL ball replay |
| Authentication and roles | Business logic | Middleware/service | Fan/admin identity and permissions |
| Match and scoring | Business logic | Domain module | Compute deliveries and persist score changes |
| Predictions and leaderboard | Business logic | Domain module | Lock and score over predictions |
| Chat moderation | Business logic | Domain module | Gemini moderation with local basic fallback |
| Grounded Ask service | Business logic | Domain module | Intent classification and match-fact lookup |
| Commentary worker | Business logic | Background worker | Generate and enqueue AI commentary |
| Outbox publisher | Business logic | Background worker | Publish committed outbox entries in order |
| PostgreSQL query helpers | Data access | Database helper | Durable reads, writes, and transactions |
| Redis client | Data access | Infrastructure adapter | Pub/Sub and rate-limit counters |
| Security and request middleware | Infrastructure | Express middleware | Security headers, CORS, request parsing, and error mapping |
| JWT and password hashing | Infrastructure | Auth infrastructure | Token signing and bcrypt verification |
| Structured logging and metrics | Infrastructure | Observability | Request correlation, service logs, and counters |
