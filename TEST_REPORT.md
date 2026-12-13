# Test Report

Fresh verification run on **13 December 2026** against commit
`d256c252890503487e3a38b7ee2cde08753c6cb5` (the code commit this report
covers; the documentation/screenshot commit that adds this file touches no
source files). Backend integration tests ran against real PostgreSQL on the
Neon **test** branch via `TEST_DATABASE_URL` — the database is never mocked.
No coverage packages were added and no `package.json` was changed; results
below come from Vitest's built-in `verbose` + `json` reporters.

## Summary

| Item | Result |
| --- | --- |
| Commit tested | `d256c252890503487e3a38b7ee2cde08753c6cb5` |
| Date | 13 December 2026 |
| Runtime | Node v24.24.0, pnpm 12.29.0 |
| Total test files | 20 (10 backend + 10 frontend) |
| Total tests | **369 passed, 0 failed, 0 skipped** |
| `pnpm lint` | Passed (3s wall) |
| `pnpm typecheck` | Passed (3s wall) |
| `pnpm build` | Passed (2s wall; Vite build 140ms) |
| Backend Vitest | 236 passed — 138.24s reported duration (139s wall) |
| Frontend Vitest | 133 passed — 5.16s reported duration (5s wall) |

## Backend — 10 files, 236 tests

188 tests are real-Postgres HTTP integration tests
(`*.integration.test.ts`, run through the app factory against
`TEST_DATABASE_URL`); 48 are unit tests that need no database.

| File | Tests | Type | What it verifies |
| --- | --- | --- | --- |
| `src/__tests__/events.integration.test.ts` | 108 | Integration | Event create/list/detail/search (filters, pagination, sort, validation envelopes), `hasBookings`, admin edit / add-seats / delete, concurrent duplicate handling, atomic seat additions, delete-vs-booking race |
| `src/__tests__/config.test.ts` | 40 | Unit | `loadConfig` fails fast on invalid `PORT`, `NODE_ENV`, `DATABASE_URL`, `CORS_ORIGINS`, short `JWT_SECRET`, malformed `JWT_EXPIRES_IN`; secret values never appear in errors; pool capped at 5 |
| `src/__tests__/auth.integration.test.ts` | 32 | Integration | Register / login / `GET /api/auth/me`, generic `401` for every bad credential, bcrypt hashing, HS256 JWTs, `requireAuth`/`requireAdmin` reading role from DB, production hash cost |
| `src/__tests__/bookings.integration.test.ts` | 29 | Integration | Book seats (price snapshot, seat decrement, sold-out/past-event guards, validation), my-bookings list newest-first, cancel with seat restoration, bookings table constraints, concurrency proofs below |
| `src/__tests__/seed.integration.test.ts` | 8 | Integration | Admin seed creates with normalised email, re-runs leave existing admin password untouched, refuses to promote a regular user, seeded admin can log in |
| `src/__tests__/app.test.ts` | 7 | Unit | App factory boots without listening, Helmet headers, exact-origin CORS with credentials disabled, preflight handling, `trust proxy` pinned to 1 |
| `src/__tests__/users.integration.test.ts` | 5 | Integration | Users table: generated id/timestamps, unique email, normalisation check constraint, role enum |
| `src/__tests__/authRateLimit.integration.test.ts` | 4 | Integration | Production auth limits (login 10 failed/15 min, registration 25/hour), `429` + `Retry-After`, per-IP buckets, successful logins don't consume the failed-attempt budget |
| `src/__tests__/health.integration.test.ts` | 2 | Integration | `GET /health` ok via injected clock; degraded `503` with no config leakage when DB is unreachable |
| `src/__tests__/deployConfig.test.ts` | 1 | Unit | Backend start command runs migrations before the server boots |

## Frontend — 10 files, 133 tests

Vitest + React Testing Library (jsdom) component/unit tests.

| File | Tests | What it verifies |
| --- | --- | --- |
| `src/format.test.ts` | 44 | Paise↔rupees conversion and INR formatting, seats-available text, event-start formatting, local-day↔instant conversion for date inputs |
| `src/adminEvents.test.tsx` | 16 | Admin list (past + upcoming, newest-first), create/edit/add-seats/delete flows, delete disabled with explanation when bookings exist, detail-view admin controls hidden for regular users |
| `src/search.test.tsx` | 15 | URL-synced search/filters: 300ms debounce, restore on load and back/forward, rupee→paise mapping, clear-filters, pagination keeping filters, hand-edited invalid params surface server errors without crashing |
| `src/api/client.test.ts` | 12 | Error-envelope → `ApiError` mapping with field details, 401-handler semantics (login/register 401s never clear the session), events API calls, `VITE_API_URL` base-URL handling |
| `src/catalogue.test.tsx` | 12 | Dashboard list and event detail (venue, category, price, seats), empty state, pager, admin creation errors (409 duplicate code, per-field 400s, client-side price validation), query-cache refetch behaviour |
| `src/App.test.tsx` | 9 | Route guards: unauthenticated visits redirect to login (including `/admin`), signed-in shell with sign-out, admin area hidden for regular users |
| `src/booking.test.tsx` | 9 | Booking totals in rupees before confirming, `SeatsAvailable` refreshed from server after booking (no optimistic counts), sold-out and already-started events disable booking |
| `src/myBookings.test.tsx` | 8 | My Bookings list with status pill and snapshotted total beside current unit price, status filter, empty states, cancellation flow |
| `src/auth/AuthContext.test.tsx` | 7 | Session restore from stored token via `/api/auth/me`, expired-token clearing on 401, unauthenticated start with no request, login/register/logout state |
| `src/deployConfig.test.ts` | 1 | `frontend/vercel.json` rewrites SPA routes to `/index.html` so deep links and refreshes load the app |

## Key invariants proven against real Postgres

- **No oversell under concurrency.** 12 parallel booking attempts race for the
  last seats (`bookings.integration.test.ts`); exactly as many succeed as
  there are seats, the rest conflict, and `SeatsAvailable` never goes
  negative — seat decrement is a conditional UPDATE inside the booking
  transaction, not a read-then-write.
- **Parallel cancellation restores seats exactly once.** A double-cancel race
  on the same booking yields exactly one success and one restoration; the
  losing request conflicts instead of double-restoring.
- **Price snapshots survive later edits.** Each booking stores
  `total_price_paise` fixed at booking time. Editing the event price
  afterwards changes the current unit price but never stored totals — My
  Bookings shows "Total paid" (snapshot) beside the current per-ticket price.
- **Bookings can never be orphaned by deletion.** `bookings.user_id` and
  `bookings.event_id` are `ON DELETE RESTRICT`
  (`backend/src/db/schema.ts`), the API rejects deletes of booked events with
  `409 event_has_bookings`, and a delete racing a booking resolves to exactly
  one winner with no orphaned rows.
- **Proxy-aware auth rate limiting.** Express `trust proxy` is pinned to
  exactly 1 hop (unit-proven in `app.test.ts`), so the per-IP limiter keys on
  the real client IP behind the Render edge; integration tests prove the
  production thresholds return `429` + `Retry-After` per IP while other IPs
  stay unaffected.

## Reproducing this run

```sh
pnpm install
cp backend/.env.example backend/.env   # fill in Neon values; TEST_DATABASE_URL
                                       # must point at the test branch/database
pnpm lint
pnpm typecheck
pnpm build

# Full suites with per-test output and machine-readable JSON:
pnpm --filter backend exec vitest run --reporter=verbose --reporter=json \
  --outputFile.json=backend-results.json
pnpm --filter frontend exec vitest run --passWithNoTests \
  --reporter=verbose --reporter=json --outputFile.json=frontend-results.json

# Equivalent plain runs:
pnpm --filter backend test
pnpm --filter frontend test
```

Backend test setup applies migrations first, so the suite passes against an
empty database. CI (`.github/workflows/ci.yml`) runs the full suite the same
way on every push and pull request, using a clean `postgres:18` service
container as `TEST_DATABASE_URL` (matching the prod Neon major version),
applying all migrations to the empty database before testing. No secrets are
required, so CI also runs on forks.
