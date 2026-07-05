# LearnLoop

A production-quality **micro-learning platform**: bite-sized courses, lesson checklists, and per-course progress tracking. Built as a portfolio project to demonstrate senior-level NestJS/TypeScript backend engineering — layered architecture, dual REST + GraphQL APIs, JWT auth with refresh-token rotation, Redis caching with explicit invalidation, full test coverage, and a Dockerized runtime.

## Stack

| Layer | Technology |
|---|---|
| API framework | NestJS 10 (TypeScript, strict-ish) |
| Database | PostgreSQL 16 + Prisma ORM |
| Cache | Redis 7 (ioredis, cache-aside) |
| APIs | REST (Express) **and** GraphQL (Apollo, code-first) |
| Auth | JWT access tokens + rotating refresh tokens, role-based guards |
| Docs | Swagger/OpenAPI at `/api/docs`, GraphQL playground at `/graphql` |
| Tests | Jest — unit (mocked) + e2e (real Postgres/Redis, via supertest) |
| Frontend | Next.js 14 (App Router) + Tailwind CSS |
| Infra | Multi-stage Dockerfile (non-root), docker-compose, GitHub Actions CI |

## Architecture

```mermaid
flowchart LR
    subgraph Client
        FE[Next.js 14 + Tailwind<br/>:3000]
    end

    subgraph API [NestJS API :3001]
        REST[REST Controllers<br/>+ Swagger /api/docs]
        GQL[GraphQL Resolvers<br/>Apollo /graphql]
        GUARDS[JwtAuthGuard + RolesGuard<br/>global]
        SVC[Services<br/>Auth · Courses · Progress]
        PRISMA[PrismaService]
        CACHE[RedisService]
    end

    PG[(PostgreSQL 16)]
    RD[(Redis 7)]

    FE -->|fetch + Bearer JWT| REST
    FE -.->|available| GQL
    REST --> GUARDS --> SVC
    GQL --> GUARDS
    SVC --> PRISMA --> PG
    SVC <-->|cache-aside<br/>60s TTL + invalidation| CACHE
    CACHE --- RD
```

Both API surfaces converge on the **same service layer**, so business rules, caching, and invalidation exist exactly once.

## Repository layout

```
learnloop/
├── docker-compose.yml       # postgres + redis + api, healthchecks, named volumes
├── .env.example             # every environment variable, documented
├── .github/workflows/ci.yml # lint → unit tests → e2e (real PG/Redis) → build
├── server/                  # NestJS API
│   ├── Dockerfile           # multi-stage, non-root production image
│   ├── prisma/              # schema.prisma + idempotent seed script
│   ├── src/
│   │   ├── auth/            # register/login/refresh-rotation/logout, JWT strategy
│   │   ├── courses/         # course+lesson CRUD, Redis caching, GraphQL resolver
│   │   ├── progress/        # completions, derived percentages, GraphQL resolver
│   │   ├── common/          # guards, decorators, exception filter, interceptor
│   │   ├── prisma/          # PrismaService (global)
│   │   ├── redis/           # RedisService (global, degrades gracefully)
│   │   └── health/          # /health for Docker healthchecks
│   └── test/                # e2e specs: auth flow + complete-lesson flow
└── client/                  # Next.js demo UI (login, course list, lesson checklist)
```

## API surface

### REST endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/auth/register` | public | Create learner account, returns token pair |
| POST | `/auth/login` | public | Exchange credentials for token pair |
| POST | `/auth/refresh` | public | **Rotate** refresh token → new pair |
| POST | `/auth/logout` | bearer | Revoke refresh token |
| GET | `/auth/me` | bearer | Current user profile |
| GET | `/courses` | public | List courses + lessons *(Redis-cached)* |
| GET | `/courses/:id` | public | Course detail *(Redis-cached)* |
| POST | `/courses` | **admin** | Create course *(invalidates cache)* |
| PATCH | `/courses/:id` | **admin** | Update course *(invalidates cache)* |
| DELETE | `/courses/:id` | **admin** | Delete course *(invalidates cache)* |
| POST | `/courses/:id/lessons` | **admin** | Add lesson *(invalidates cache)* |
| PATCH | `/lessons/:id` | **admin** | Update lesson *(invalidates cache)* |
| DELETE | `/lessons/:id` | **admin** | Delete lesson *(invalidates cache)* |
| POST | `/progress/lessons/:id/complete` | bearer | Mark lesson complete → fresh progress |
| DELETE | `/progress/lessons/:id/complete` | bearer | Un-mark lesson |
| GET | `/progress/courses/:id` | bearer | My progress in one course |
| GET | `/progress/overview` | bearer | My progress across all courses |
| GET | `/health` | public | Liveness probe |

Every REST response uses one envelope: `{ "success": true, "data": … }` on success, `{ "success": false, "error": { statusCode, message, path, timestamp } }` on failure.

### GraphQL (POST `/graphql`)

| Operation | Type | Auth | Description |
|---|---|---|---|
| `courses` | query | public | All courses with lessons + computed `lessonCount`, `totalMinutes` |
| `course(id)` | query | public | One course |
| `myProgress` | query | bearer | Progress across all courses |
| `myCourseProgress(courseId)` | query | bearer | Progress in one course |
| `completeLesson(lessonId)` | mutation | bearer | Complete a lesson → returns updated course progress |

## Caching strategy (Redis)

The course catalog is **read-heavy, write-rare** — the ideal cache candidate. The pattern is **cache-aside with delete-on-write invalidation**:

1. **Reads** (`GET /courses`, `GET /courses/:id`, and the equivalent GraphQL queries) check Redis first (`courses:list`, `courses:<id>`). On a miss, they query Postgres and populate the key with a **60-second TTL**.
2. **Writes** (any admin create/update/delete of a course *or one of its lessons*) delete both the list key and the affected course's detail key. The next reader rebuilds the cache, so admin edits are visible immediately.
3. The TTL is a safety net, not the consistency mechanism — if an invalidation is ever bypassed (e.g. manual DB edit), staleness self-heals within a minute.
4. Redis is treated as an optimization, never a dependency: if it is down, every cache call degrades to a miss and the API serves straight from Postgres.

Per-user **progress is deliberately not cached** — low hit rate (one user per key), high write frequency, and a stale checklist right after clicking "complete" would be a bug users notice.

The full annotated implementation is in [`server/src/courses/courses.service.ts`](./server/src/courses/courses.service.ts).

## Why NestJS?

- **Structure at scale** — modules, providers, and dependency injection give the codebase an enforced shape; every feature reads the same way (module → controller/resolver → service → Prisma).
- **First-class cross-cutting concerns** — auth, roles, validation, response shaping, and error mapping live in guards/pipes/interceptors/filters instead of being copy-pasted into handlers.
- **One service layer, two transports** — the same DI container serves REST controllers and GraphQL resolvers, which is exactly what this project demonstrates.
- **Testability** — constructor injection makes services trivially unit-testable with mocked Prisma/Redis, while `@nestjs/testing` boots the whole app for e2e.

## Running it

### Option A — Docker (one command)

```bash
cp .env.example .env
docker compose up --build
```

> Already running a local PostgreSQL on 5432? Set `POSTGRES_HOST_PORT=5433` in `.env` — the containers talk to each other over the internal network either way.

This starts Postgres, Redis, and the API (which applies the Prisma schema and seeds demo data on boot):

- API: http://localhost:3001 — Swagger at [/api/docs](http://localhost:3001/api/docs), GraphQL at [/graphql](http://localhost:3001/graphql)
- Then run the frontend locally: `cd client && npm install && npm run dev` → http://localhost:3000

### Option B — full local dev

```bash
# 1. Infra only
docker compose up postgres redis -d

# 2. API (hot reload)
cd server
cp ../.env.example .env      # then change DATABASE_URL host to localhost & REDIS_HOST=localhost
npm install
npx prisma db push           # apply schema
npx prisma db seed           # 5 courses / 25 lessons / 3 users
npm run start:dev

# 3. Frontend
cd ../client
npm install
npm run dev
```

### Demo accounts (password: `demo1234`)

| Email | Role |
|---|---|
| `admin@learnloop.dev` | ADMIN — full course/lesson CRUD |
| `learner@learnloop.dev` | LEARNER — pre-seeded with some progress |
| `sam@learnloop.dev` | LEARNER — clean slate |

## Tests

```bash
cd server
npm test          # unit tests (services, fully mocked — no infra needed)
npm run test:e2e  # e2e (needs postgres + redis running; see Option B step 1)
npm run lint
```

- **Unit**: auth service (rotation + reuse detection), courses service (cache hit/miss/invalidation), progress service (percentage math, idempotency).
- **E2E**: the complete auth lifecycle (register → login → refresh rotation → reuse rejection → logout) and the complete-lesson flow (admin creates content → learner progresses 0% → 50% via REST → 100% via the GraphQL mutation), against real Postgres and Redis.

CI (GitHub Actions) runs lint → unit → e2e (with Postgres/Redis service containers) → build for the server, plus lint → build for the client, on every push.
