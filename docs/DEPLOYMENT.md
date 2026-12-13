# Deployment

Operator runbook for the live system. For architecture and
local setup, see the [README](../README.md).

The live system ([ADR 0005](./adr/0005-vercel-render-deployment.md)):

| Piece | URL |
| --- | --- |
| Frontend (Vercel) | https://event-ticket-booking-system-ochre.vercel.app |
| Backend (Render) | https://event-ticket-booking-system-h9p8.onrender.com |
| Database | Neon **prod** branch (PostgreSQL 18) |

## Neon branches and endpoints

Use three Neon branches: **dev** (local development), **test** (backend
tests/tooling only), and **prod** (the live system). Each branch offers two
endpoint styles; copy the right one per environment from the Neon console:

- **Pooled** endpoint → runtime `DATABASE_URL` (the running backend's `pg`
  pool is capped at 5 connections for the single instance).
- **Direct** (non-pooled) endpoint → `DIRECT_DATABASE_URL`, preferred by
  migration and seed tooling because pooled (PgBouncer) connections are not
  suitable for DDL/migrations.

Migration and seed tooling uses `DIRECT_DATABASE_URL` when set and falls back
to `DATABASE_URL` locally and in CI (plain Postgres has no pooler). Never
point `TEST_DATABASE_URL` at prod.

## Vercel (frontend)

- Import the repo with **Root Directory `frontend/`** and the Vite preset.
  Build command `pnpm build` (the package script runs `tsc -b && vite
  build`); output directory `dist`.
- Environment variable (Production): `VITE_API_URL` set to the deployed
  backend URL (`https://event-ticket-booking-system-h9p8.onrender.com`).
  The client trims trailing slashes and falls back to
  `http://localhost:3000` when unset.
- SPA routing is handled in-repo by `frontend/vercel.json`, which rewrites
  every path to `/index.html` (static assets are still served directly).
  Direct loads and refreshes on `/admin`, `/my-bookings`, `/events/:id`,
  etc. therefore load the app instead of a platform 404 — no dashboard
  setting needed. A deploy-config test pins this rewrite.
- Merges to `main` redeploy production. Rollback = promote the previous
  deployment in the Vercel dashboard.

## Render (backend)

The service is recorded as code in [`render.yaml`](../render.yaml)
(Render Blueprint: **New → Blueprint** on the repo). Manual equivalent:

- **Web service**, runtime Node 24, plan **free**, root = repo root.
- Build command:
  `corepack enable && pnpm install --frozen-lockfile && pnpm --filter backend build`
- Start command: `pnpm --filter backend start`. The package `start` script
  runs `drizzle-kit migrate && node dist/server.js`, so migrations apply
  (against `DIRECT_DATABASE_URL`, falling back to `DATABASE_URL`) **before**
  the server boots. A failed migration exits non-zero, the deploy is marked
  failed, and the previous version keeps serving — new code never boots on
  an old schema.
- Production environment (secrets are `sync: false` in the blueprint and
  prompted for at apply time; never commit their values):

  | Variable | Production value |
  | --- | --- |
  | `DATABASE_URL` | Neon prod **pooled** endpoint |
  | `DIRECT_DATABASE_URL` | Neon prod **direct** endpoint |
  | `NODE_ENV` | `production` |
  | `PORT` | Injected by Render automatically — do not set manually |
  | `CORS_ORIGINS` | `https://event-ticket-booking-system-ochre.vercel.app,http://localhost:5173` |
  | `JWT_SECRET` | Random secret ≥ 32 chars, e.g. `openssl rand -hex 32` |
  | `JWT_EXPIRES_IN` | `24h` |

  `ADMIN_EMAIL`/`ADMIN_PASSWORD` must **never** be set in the Render runtime
  environment (see the seed ordering below).
- Logs are pino JSON on stdout, visible in the Render dashboard Logs tab.
- **Free-tier cold start:** the service spins down after a period of
  inactivity (~15 minutes). The next request then waits for wake-up
  (roughly 30–60 seconds) before responding normally. Retry a slow first
  `/health` probe instead of treating it as an outage; no keep-alive pings
  are used, by design.

## Admin seed (one-time, before registrations open)

Ordering matters: (1) prod migrations are applied — the first deploy's
migrate-on-start does this, or run `db:migrate` against prod manually;
(2) run the seed **once from a trusted local machine** against the prod
direct connection; (3) sign in as the seeded admin on the live site to
verify; (4) only then announce registrations.

```sh
# Prod values inline in your shell only — never committed, never on Render.
# Variables already set in the shell win over backend/.env values.
DIRECT_DATABASE_URL='<prod direct endpoint>' \
ADMIN_EMAIL='<admin email>' ADMIN_PASSWORD='<strong password>' \
  pnpm --filter backend db:seed
```

The seed is idempotent (re-runs leave an existing admin's password
untouched) and refuses to promote an existing regular user.

## CORS behaviour and Vercel previews

CORS is an exact-origin allowlist from `CORS_ORIGINS` with credentials
disabled (bearer tokens, no cookies). Allowed origins receive
`Access-Control-Allow-Origin`; any other origin receives no CORS headers
and browsers block the response. Production allows the exact Vercel
production origin plus `http://localhost:5173` for local development.

Vercel preview deployments get unique `*.vercel.app` origins that are
deliberately **not** in the production allowlist: a preview serves the app
shell, but its API calls are blocked by CORS. Previews are therefore
**visual-only against the API** by design — do not widen production
`CORS_ORIGINS` for them.

## Proxy awareness and rate limiting

Express is configured with `trust proxy` of exactly 1 hop (the Render
edge), so `req.ip` — and therefore the per-IP auth rate limiter — sees the
real client IP rather than the platform proxy. Smoke evidence: repeated
failed logins from behind the proxy eventually receive `429` +
`Retry-After`, and spoofed `X-Forwarded-For` values do not create fresh
buckets (only the trusted hop is honored).

## Migration promotion and rollback

Promotion order for every migration: generate → apply to the **test**
branch (and CI's empty `postgres:18` database) → dev branch → prod. In prod
the deploy's migrate-on-start applies new migrations automatically.

Rollback paths, in order of preference:

1. **Code rollback** — redeploy the previous backend version (Render
   dashboard, previous successful deploy) and promote the previous Vercel
   deployment. Safe only when the new schema remains backward compatible
   with the old code, which is why prod migrations must be additive and
   forward-only: never edit an applied migration, add a new one.
2. **Disaster recovery (Neon point-in-time restore)** — restore the prod
   branch to a pre-incident timestamp (creates a new branch; the retention
   window depends on the Neon plan), repoint `DATABASE_URL` /
   `DIRECT_DATABASE_URL` at the restored branch's pooled/direct endpoints,
   redeploy the backend, and verify `/health`. Re-run the admin seed only
   if the restore point predates seeding (the seed is idempotent and safe
   to re-run).

## Smoke checks after a deploy

```sh
# Health (retry once or twice: the first call may pay the cold-start wake-up)
curl https://event-ticket-booking-system-h9p8.onrender.com/health
#   -> {"status":"ok","database":"ok",...}
# CORS: exact prod origin is echoed, unknown origins get no such header
curl -i -H 'Origin: https://event-ticket-booking-system-ochre.vercel.app' \
  https://event-ticket-booking-system-h9p8.onrender.com/health
```

Then exercise the core journeys on the live site (these mutate prod data —
use clearly-named smoke records, e.g. an event code starting `SMOKE-`):

1. Register and log in as a regular user.
2. Sign in as the seeded admin and create an event.
3. As the user, find the event via dashboard search/filters.
4. Book tickets; confirm the snapshotted total and decreased seats.
5. Cancel the booking before the event starts; confirm seats are restored.
6. As admin, edit the event / add seats; confirm deleting the booked event
   is rejected.
7. Confirm expired/invalid-token handling: an authenticated call with a bad
   token returns `401` and clears the session to the login page (a `401`
   from the login form itself stays a form error).
