# Event Ticket Booking System

A full-stack MVP where **Users** book seats at **Events** managed by **Admins**.
Domain language lives in [`GLOSSARY.md`](./GLOSSARY.md); architectural decisions
are recorded in [`docs/adr/`](./docs/adr/).

## Stack

- **Frontend** (`frontend/`): React + TypeScript + Vite SPA, deployed statically
  to Vercel (planned deployment — see ADR 0005).
- **Backend** (`backend/`): TypeScript + Express REST API, deployed as a single
  long-lived service on Render's free tier (planned — see ADR 0005). The free
  tier spins the service down when idle, so the first request after a quiet
  period pays a cold-start wake-up; that trade-off is accepted and documented
  here rather than hidden with keep-alive pings.
- **Database**: PostgreSQL on Neon (separate dev/test/prod branches) via the
  `pg` driver and Drizzle ORM migrations — no Docker locally.

## PostgreSQL version

The prod Neon branch runs **PostgreSQL 18.7** (major version **18**), confirmed
from the Neon dashboard. CI pins its Postgres service container to the same
major (`postgres:18` in `.github/workflows/ci.yml`), so tests run against the
engine production uses.

## Prerequisites

- Node.js 24
- pnpm (version pinned by `packageManager` in the root `package.json`)

## Backend configuration

Copy `backend/.env.example` to `backend/.env` and fill in your Neon branch
values. The backend fails fast at boot if any core variable is missing or
invalid, and error messages never print secret values.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon **pooled** endpoint for the running backend (dev branch locally). |
| `DIRECT_DATABASE_URL` | Neon **direct** (non-pooled) endpoint, used by migrations when set; falls back to `DATABASE_URL`. |
| `TEST_DATABASE_URL` | Neon **test** branch used only by tests/tooling, never by the production app. In CI this points at the Postgres service container instead. |
| `NODE_ENV` | `development`, `test`, or `production`. |
| `PORT` | Port the backend listens on (for example `3000`). |
| `CORS_ORIGINS` | Comma-separated exact frontend origins, e.g. `http://localhost:5173`. Credentials are disabled; bearer tokens are used. |

## Local development

```sh
pnpm install
cp backend/.env.example backend/.env   # then fill in your Neon values
pnpm --filter backend db:migrate       # apply migrations (dev branch)
pnpm --filter backend dev              # http://localhost:3000
curl http://localhost:3000/health      # -> {"status":"ok","database":"ok",...}
pnpm --filter frontend dev             # http://localhost:5173
```

`GET /health` is unauthenticated: it runs `SELECT 1` against the database and
reports `degraded` (HTTP 503) without leaking configuration when the database
is unreachable.

## Tests

Backend tests are HTTP integration tests against a **real** PostgreSQL
database (the Neon test branch locally, the CI service container in CI) —
the database is never mocked. Test setup applies migrations first, so the
suite passes against an empty database.

```sh
pnpm --filter backend test   # needs TEST_DATABASE_URL (backend/.env locally)
```

## All checks

CI runs the same checks on every push and pull request, for both packages:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

GitHub Actions (`.github/workflows/ci.yml`) runs these with a `postgres:18`
service container as `TEST_DATABASE_URL`. No secrets are required, so CI also
runs on forks.

## Migrations

```sh
pnpm --filter backend db:generate   # after editing backend/src/db/schema.ts
pnpm --filter backend db:migrate    # apply to DIRECT_DATABASE_URL ?? DATABASE_URL
```

Migrations are forward-only in production; they promote test → dev → prod.
