# Test Report

Backend integration tests run
against real PostgreSQL on the Neon test branch (`TEST_DATABASE_URL`). The
suite does not mock the database. Results come from the Vitest `verbose` and
`json` reporters. No coverage package or `package.json` change was needed.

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

188 tests are HTTP integration tests against real Postgres. 48 are unit
tests that need no database.

| File | Tests | Type | What it verifies |
| --- | --- | --- | --- |
| `src/__tests__/events.integration.test.ts` | 108 | Integration | Event create, list, detail, and search; validation; `hasBookings`; admin edit, add-seats, and delete; concurrent duplicates; delete-versus-booking race |
| `src/__tests__/config.test.ts` | 40 | Unit | `loadConfig` validation for `PORT`, `NODE_ENV`, `DATABASE_URL`, `CORS_ORIGINS`, `JWT_SECRET`, and `JWT_EXPIRES_IN`; no secret values in errors; pool maximum of 5 |
| `src/__tests__/auth.integration.test.ts` | 32 | Integration | Register, login, and `GET /api/auth/me`; generic `401` responses; bcrypt and HS256 JWTs; database-backed `requireAuth` and `requireAdmin`; production hash cost |
| `src/__tests__/bookings.integration.test.ts` | 29 | Integration | Book (snapshot, seat decrement, sold-out and started-event guards); my-bookings list; cancel and seat restore; table constraints; concurrency proofs |
| `src/__tests__/seed.integration.test.ts` | 8 | Integration | Admin seed create, idempotent rerun, and no-promote refusal; seeded admin login |
| `src/__tests__/app.test.ts` | 7 | Unit | App factory without listening; Helmet headers; exact-origin CORS; preflight; `trust proxy` set to 1 |
| `src/__tests__/users.integration.test.ts` | 5 | Integration | Users table constraints: unique and normalised email, generated id and timestamps, valid roles |
| `src/__tests__/authRateLimit.integration.test.ts` | 4 | Integration | Production limits (10 failed logins per 15 minutes; 25 registrations per hour); `429` with `Retry-After`; per-IP buckets |
| `src/__tests__/health.integration.test.ts` | 2 | Integration | `GET /health` success with injected clock; `503 degraded` with no configuration leakage |
| `src/__tests__/deployConfig.test.ts` | 1 | Unit | Start command runs migrations before boot |

## Frontend — 10 files, 133 tests

Vitest and React Testing Library tests in jsdom.

| File | Tests | What it verifies |
| --- | --- | --- |
| `src/format.test.ts` | 44 | Paise and rupee conversion; INR formatting; seats text; event start formatting; local day to instant conversion |
| `src/adminEvents.test.tsx` | 16 | Admin list, create, edit, add-seats, and delete; delete disabled with bookings; detail controls hidden from regular users |
| `src/search.test.tsx` | 15 | URL-synced filters: 300ms debounce, restore on load and back/forward, clear filters; invalid parameters surface server errors |
| `src/api/client.test.ts` | 12 | Error envelope to `ApiError`; 401 handler rules; events calls; `VITE_API_URL` handling |
| `src/catalogue.test.tsx` | 12 | List and detail views; empty state; pager; admin create errors; query cache |
| `src/App.test.tsx` | 9 | Route guards and redirects; signed-in shell; admin link hidden from regular users |
| `src/booking.test.tsx` | 9 | Booking totals; server-refreshed seat count; sold-out and started events disabled |
| `src/myBookings.test.tsx` | 8 | Bookings list with status pill and snapshotted total; status filter; empty states; cancellation |
| `src/auth/AuthContext.test.tsx` | 7 | Session restore from stored token; expired-token clearing; login, register, logout |
| `src/deployConfig.test.ts` | 1 | Vercel SPA rewrite to `/index.html` |

## Key invariants proven against real Postgres

- **No oversell under concurrency.** 12 parallel attempts race for the last
  seats. Exactly as many succeed as there are seats. The rest conflict.
  `SeatsAvailable` stays non-negative because the decrement is a conditional
  `UPDATE` in the booking transaction.
- **Parallel cancellation restores seats once.** Two parallel cancels of one
  booking produce one success and one seat restoration. The losing request
  conflicts.
- **Price snapshots survive later edits.** A booking stores
  `total_price_paise` at booking time. A later event price edit changes the
  current unit price. Stored totals, and Total paid in My Bookings, stay
  unchanged.
- **Deletion cannot orphan a booking.** `bookings.user_id` and
  `bookings.event_id` use `ON DELETE RESTRICT`
  (`backend/src/db/schema.ts`). Deletes of booked events return
  `409 event_has_bookings`. A delete that races a booking has exactly one
  winner and leaves no orphaned rows.
- **Rate limiting follows the proxy.** `trust proxy` is 1 (`app.test.ts`), so
  the limiter keys on the real client IP address. Integration tests confirm
  `429` with `Retry-After` at production thresholds, per IP address.

## Reproducing this run

```sh
pnpm install
cp backend/.env.example backend/.env   # set TEST_DATABASE_URL to the test branch
pnpm lint
pnpm typecheck
pnpm build

pnpm --filter backend exec vitest run --reporter=verbose --reporter=json \
  --outputFile.json=backend-results.json
pnpm --filter frontend exec vitest run --passWithNoTests \
  --reporter=verbose --reporter=json --outputFile.json=frontend-results.json

pnpm --filter backend test
pnpm --filter frontend test
```

Test setup applies migrations, so the suite passes against an empty database.
CI runs the same suite on a clean `postgres:18` container
(`.github/workflows/ci.yml`) and applies migrations first. CI needs no
secrets.
