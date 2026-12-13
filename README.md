# Event Ticket Booking System

You book seats at events that admins manage. The app solves one hard problem
well: it keeps seats and prices correct when many people book at the same
time. For domain terms, see [the glossary](./docs/GLOSSARY.md). For design
decisions, see the [architecture decision records](./docs/adr/).

Live demo:

- Frontend (Vercel): https://event-ticket-booking-system-ochre.vercel.app
- Backend health (Render): https://event-ticket-booking-system-h9p8.onrender.com/health
- Test report: [369/369 tests pass](./TEST_REPORT.md)

Render stops idle free-tier services. The first request after an idle period
can take 30-60 seconds. Retry the health check once before you treat a slow
response as an outage.

## Architecture

The frontend is a React, TypeScript, and Vite single-page app in `frontend/`.
The backend is a TypeScript and Express REST API in `backend/`. The database
is Neon PostgreSQL 18.7 (major version 18) through the `pg` driver and Drizzle
migrations. CI runs the same Postgres major in a `postgres:18` container, so
tests run against the engine that production uses.

The system guarantees the following properties:

- **Atomic booking.** A booking, a cancellation, an edit, and an add-seats
  operation each run in one database transaction with a conditional update.
  `SeatsAvailable` cannot go negative, and a booking cannot target a deleted
  event. A 12-racer oversell test and a parallel double-cancel test prove
  both properties against real Postgres. See [the test report](./TEST_REPORT.md).
- **Integer paise prices.** The database stores `price_paise` and
  `total_price_paise` as integers. The UI converts between rupees and paise
  at the edges. A booking stores its total at booking time, so a later price
  edit changes the current unit price and leaves the amount the user paid
  unchanged.
- **URL-synced filters.** Catalogue search and filters live in the URL query
  string. Text inputs debounce into the URL. Selects and dates update it
  immediately. A filtered view survives a reload and browser back and
  forward navigation.
- **Server-authoritative auth.** Passwords use bcrypt. Sessions use HS256
  JSON Web Tokens. Each request reads the role from the database.
  Registration creates regular users only. The seed script creates admins.
  Frontend route guards affect only the user interface.
- **Server-authoritative seat counts.** A mutation invalidates the relevant
  queries and refetches them. The client displays no seat count that the
  server has not returned.

### Repo map

```text
backend/src/       auth/, events/, bookings/, db/ (Drizzle schema)
backend/drizzle/   forward-only SQL migrations
frontend/src/      pages/, components/, api/, auth/, format.ts
docs/adr/          architecture decisions (0001-0005)
docs/agents/       issue tracker and triage conventions
docs/screenshots/  final UI screenshots
prompts/           raw session transcripts (01-10)
TEST_REPORT.md     measured test results
```

### API

All routes except health, registration, and login require a bearer token.
Admin routes also require the database role `admin`.

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /health` | Public | Database check. Returns `503 degraded` if the database is unreachable. |
| `POST /api/auth/register` | Public | Create a regular user and return a token. Rate limited. |
| `POST /api/auth/login` | Public | Return a token, or a generic `401` for any bad credential. Rate limited. |
| `GET /api/auth/me` | User | Return the current user. |
| `GET /api/events` | User | List upcoming events, paginated. |
| `GET /api/events/search` | User | Search with filters, paginated. The `includePast` option requires admin. |
| `GET /api/events/:id` | User | Get one event. |
| `POST /api/events` | Admin | Create an event. |
| `PUT /api/events/:id` | Admin | Edit an event. Price edits keep existing booking snapshots. |
| `POST /api/events/:id/add-seats` | Admin | Increase capacity and seats available in one transaction. |
| `DELETE /api/events/:id` | Admin | Delete an event. Returns `409` if bookings exist. |
| `POST /api/events/:id/book` | User | Book seats and snapshot the total in one transaction. |
| `GET /api/bookings/me` | User | List your bookings, newest first, with snapshotted totals. |
| `POST /api/bookings/:id/cancel` | User | Cancel your booking before it starts and restore its seats. |

## Run locally

You need Node.js 24, pnpm (the version is pinned in the root `package.json`),
and Neon PostgreSQL with separate dev and test branches. You can also use any
reachable PostgreSQL 18 instance. For each branch, copy the pooled endpoint
to `DATABASE_URL` and the direct (non-pooled) endpoint to
`DIRECT_DATABASE_URL`.

1. Install dependencies and create the env files:

   ```sh
   pnpm install
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env
   ```

2. Set the values in `backend/.env`. The backend stops at boot if a required
   value is missing or invalid. Error messages name the variable and omit
   secret values.

   | Variable | Where | Purpose |
   | --- | --- | --- |
   | `DATABASE_URL` | Backend | Neon pooled endpoint for the running backend. |
   | `DIRECT_DATABASE_URL` | Backend | Neon direct endpoint for migrations and seeding. Falls back to `DATABASE_URL`. |
   | `TEST_DATABASE_URL` | Backend tests | Test branch or database. Tests use this value only. Never point it at production. |
   | `NODE_ENV` | Backend | `development`, `test`, or `production`. |
   | `PORT` | Backend | Listening port, for example `3000`. |
   | `CORS_ORIGINS` | Backend | Comma-separated exact frontend origins, for example `http://localhost:5173`. |
   | `JWT_SECRET` | Backend | Signing secret, at least 32 characters. Rotation invalidates all tokens. |
   | `JWT_EXPIRES_IN` | Backend | Token lifetime such as `24h`. The default is `24h`. |
   | `VITE_API_URL` | Frontend | Backend base URL. The default is `http://localhost:3000`. |
   | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seed only | Admin credentials for `db:seed`. The running backend ignores them. |

3. Apply migrations to the dev branch:

   ```sh
   pnpm --filter backend db:migrate
   ```

   Migrations are forward-only. To change the schema, edit
   `backend/src/db/schema.ts`, run `pnpm --filter backend db:generate`, and
   commit the new migration. Never edit a migration that you have applied.

4. Optional: create an admin. Uncomment `ADMIN_EMAIL` and `ADMIN_PASSWORD`
   in `backend/.env`, then run the seed:

   ```sh
   pnpm --filter backend db:seed
   ```

   The seed creates the admin if the email is absent, leaves an existing
   admin password unchanged, and refuses to promote a regular user. No
   public route creates an admin. Registration creates a regular user and
   returns a token. Login returns the same generic `401` for every bad
   credential combination. The server rate-limits auth endpoints by IP
   address: 10 failed logins per 15 minutes and 25 registrations per hour.
   A breach returns `429` with `Retry-After`.

5. Start the backend and the frontend in separate terminals:

   ```sh
   pnpm --filter backend dev   # http://localhost:3000
   pnpm --filter frontend dev  # http://localhost:5173
   ```

6. Check the backend:

   ```sh
   curl http://localhost:3000/health
   ```

   A healthy response contains `"status":"ok"` and `"database":"ok"`.

Troubleshooting:

- **API calls fail from a working page.** Confirm that the frontend variable
  is named `VITE_API_URL`. Confirm that `CORS_ORIGINS` matches the frontend
  origin exactly. `http://127.0.0.1:5173` differs from
  `http://localhost:5173`. Rebuild or restart the frontend after you change
  a `VITE_` variable, because Vite reads these values at startup.
- **Boot stops with a `JWT_SECRET` error.** Set a secret of at least 32
  characters, for example with `openssl rand -hex 32`.

## Tests

Backend tests call the real HTTP API against a real PostgreSQL database.
The suite does not mock the database. Test setup applies migrations, so the
suite passes against an empty test database. Frontend tests use Vitest and
React Testing Library in jsdom. The measured run passes 369 of 369 tests.
For per-file counts, durations, and proven invariants, see
[the test report](./TEST_REPORT.md).

```sh
pnpm --filter backend test   # uses TEST_DATABASE_URL from backend/.env
pnpm --filter frontend test
pnpm lint
pnpm typecheck
pnpm build
```

CI runs lint, typecheck, test, and build on every push and pull request.
GitHub Actions applies all migrations to an empty `postgres:18` database
before it runs the tests. CI needs no secrets and runs on forks.

## My AI Usage

I used OpenCode coding agents for day-to-day implementation, inside the
guardrails in `AGENTS.md` and `docs/agents/`. I used Google Search for production deployment debugging. You can
read the raw OpenCode transcripts for slices 01-10 in
[the prompts folder](./prompts/), redacted only for local paths.

I worked spec-first, slice by slice, from the walking skeleton through
deployment. Slices 1-9 used strict RED/GREEN TDD: failing tests and the code
that passes them landed in separate commits. The final UI overhaul (10)
intentionally skipped that commit splitting and instead kept every existing
test green while I verified each flow by hand. Throughout, I tested
persistence, transaction, and concurrency rules against real Postgres and
never mocked the database.

I reviewed every pull request and diff before I merged it to `main`, and I
set the constraints the agents worked within: integer paise with
booking-time snapshots, atomic conditional updates, no optimistic seat
counts, and proxy-aware rate limiting. Live deployment and QA surfaced the
problems I then fixed: a `VITE_API_BASE_URL` versus `VITE_API_URL` mismatch,
Vercel SPA rewrite 404s, and mobile gaps. I directed the final visual
overhaul and verified home, booking, my bookings, and admin end to end.

## Deployment

The frontend runs on Vercel. The backend runs on Render and applies
migrations before it starts. The database is the Neon prod branch. For
endpoints, branch setup, seeding order, CORS, rollback, and smoke checks,
see [the deployment runbook](./docs/DEPLOYMENT.md).

## Screenshots

The screenshots show the final UI on a seeded Neon test branch.
No production data appears in them. You can find the image files in
[the screenshots folder](./docs/screenshots/).

| Desktop catalogue | Mobile catalogue |
| --- | --- |
| ![Home page on desktop](docs/screenshots/home-desktop.png) | ![Home page on mobile](docs/screenshots/home-mobile.png) |

![Event detail page with the booking widget](docs/screenshots/event-detail.png)

The event detail page shows the booking widget.

![My bookings page](docs/screenshots/my-bookings.png)

The first booking shows a snapshotted total paid of ₹2,850.00 beside the
current unit price of ₹1,150.00, after a price edit. The pill shows the
`confirmed` status.

![Admin page](docs/screenshots/admin-desktop.png)

The admin page shows the sticky Create event form beside the All events list.
