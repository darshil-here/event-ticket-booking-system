# Event ticket booking system decisions

**Session ID:** ses_d9a14a42fffeS6pBO6SKzFVXUE
**Created:** 12/11/2026, 9:54:13 PM
**Updated:** 12/12/2026, 12:10:57 PM

---

## User

/grill-with-docs

I want to build a full-stack event ticket booking system (backend for a REST API, frontend for a React + Tailwind SPA).

Here is the core product scope I'm starting from:

Users & Auth:
- Regular users and admins, using token-based auth (JWT).
- Auth routes: `POST /api/auth/register`, `POST /api/auth/login`.
- Event and booking routes are protected.

Events:
- Each event has a unique ID, unique event code, name, venue, category (e.g. concert, conference, sports, theatre), date/time, ticket price, and seats available.
- Protected routes: `GET /api/events` (upcoming events), `GET /api/events/search` (filter by name, venue, category, date range, price range).
- Admin-only routes: `POST /api/events`, `PUT /api/events/:id`, `DELETE /api/events/:id`, `POST /api/events/:id/add-seats` (`{ "seats": 50 }`).

Bookings & Business Rules:
- Protected routes: `POST /api/events/:id/book` (`{ "tickets": 2 }`), `GET /api/bookings/me`, `POST /api/bookings/:id/cancel`.
- Event codes must be unique across create and update.
- Ticket count must be a whole number >= 1 and <= seats available; invalid requests must fail cleanly without changing seat count.
- Past events cannot be booked.
- Bookings record user, event, ticket count, total price (snapshotted from ticket price at booking time), booking timestamp, and status (`confirmed` or `cancelled`).
- Only the user who made a booking can cancel it, only before the event starts, and only once; cancelling restores seats.

Frontend:
- Register/login, upcoming events dashboard with search/filters, booking flow (disabled when sold out or started), "My Bookings" with cancel action when eligible, and an admin UI for creating/editing/deleting events and adding seats.

I haven't locked in the backend framework, database, data access layer, auth/admin setup, concurrency strategy, edge-case behavior, or frontend architecture yet. Grill me on the tech choices, domain ambiguities, and trade-offs so we settle every decision explicitly before writing the spec.

---

## Assistant

Grilling you with docs — loading the grilling + domain-modeling skills and checking your repo's current glossary/ADRs before I start.

---

## Assistant

## Facts found in the repo (not questions for you)

- pnpm monorepo already scaffolded: `frontend/` + `backend/`.
- Frontend: Vite + React 19 + TypeScript. **No Tailwind, router, or data-fetching library yet.**
- Backend: empty `package.json` only — no framework, DB, or ORM chosen.
- No `GLOSSARY.md` and no `docs/adr/` yet. I’ll create glossary entries only for terms you actually resolve, and ADRs only for hard-to-reverse trade-offs (e.g. database, auth storage). Nothing written until you answer.

## Round 1 — the frontier

Answer per-number: **“yes” accepts my recommendation**, or pick another option / correct me.

---

❓ **Q1** - **Purpose and explicit non-goals**: Is this a learning/demo/portfolio MVP, or must it be production-ready for the public? This decides everything downstream: real payments, email verification/password reset, refund money movement, e-tickets/QR, waitlists, reviews — none are in your scope text, but “total price” could imply checkout later.

➡️ **Yes = demo/MVP scope.** No payment gateway (price is recorded/snapshotted only), no email flows, no waitlist, no QR tickets, no money refunds — cancellation only restores seats. If you want production, say so now and the tree grows a lot.

---

❓ **Q2** - **Backend framework**: Options: (a) TypeScript + Hono, (b) TypeScript + Express, (c) NestJS, (d) Python + FastAPI. Your frontend is already TS and the workspace is pnpm/Node, so a second language/toolchain is a real cost; Nest’s DI/modules are heavy for this size; Express is the familiar default but looser.

➡️ **Yes = TypeScript + Hono** on Node, with Zod validation. Lightweight, same language as the frontend, middleware model suits JWT route protection. Express is the credible fallback if you prefer familiarity over strictness.

---

❓ **Q3** - **Database**: Options: (a) PostgreSQL, (b) SQLite, (c) MongoDB. The hard problems here are transactional: unique event codes, and “decrement seats only if enough remain” under concurrent bookings. Mongo makes that counter logic awkward; SQLite is single-writer and will hurt under booking contention (and your `AGENTS.md` requires testing persistence/concurrency against the real DB, no mocking).

➡️ **Yes = PostgreSQL** (local via Docker Compose for dev/tests). Atomic conditional updates and transactions are first-class, and concurrency behaviour in tests will match production.

---

❓ **Q4** - **Data access layer**: Options (assuming Q3=yes): (a) Drizzle ORM + migrations, (b) Prisma, (c) raw SQL via `pg`. Prisma has the nicest DX but a heavier generated client/runtime and more magic around transactions; raw SQL is transparent but untyped.

➡️ **Yes = Drizzle + Drizzle Kit migrations.** Type-safe TS queries, explicit transactions (important for book/cancel), schema stays readable. This is a lock-in-ish choice, so it earns an ADR if you accept it.

---

❓ **Q5** - **Token mechanics**: Options: (a) stateless Bearer JWT only — no refresh token, no server-side revocation, logout is client-side; (b) short-lived access JWT + refresh-token rotation; (c) httpOnly cookie session/JWT. Your spec says “token-based auth (JWT)” and it’s an SPA: cookies are safest against XSS but add CORS/CSRF handling; `localStorage` is simplest for an SPA demo but a stolen token lives until expiry. Passwords presumably hashed with argon2id or bcrypt — not specified in your scope.

➡️ **Yes = (a), Bearer access JWT only**, expiry **24h**, stored in `localStorage` by the SPA, passwords hashed with **argon2id**. Trade-off accepted explicitly: no revocation/refresh in v1; a leaked token is valid until it expires. Tell me the expiry you want if 24h is wrong.

---

❓ **Q6** - **How does the first admin exist?** Your scope says admins exist and admin routes are protected, but never says how anyone becomes admin. The dangerous shortcut is “let `register` accept a `role` field” — then anyone can self-promote. Alternatives: seed script reading `ADMIN_EMAIL`/`ADMIN_PASSWORD` from env, or manual DB edit.

➡️ **Yes = registration always creates a regular user (any `role` in the payload is ignored/rejected); the first admin is created by an idempotent seed script from env vars.** There is no API to promote users in v1. If you want a different provisioning story, this is the moment.

---

❓ **Q7** - **What is “seats available”, mechanically?** Two models: (a) a stored `seatsAvailable` counter mutated transactionally on book/cancel/add-seats; (b) derived: `capacity − Σ(confirmed tickets)`. Derived can’t drift but forces capacity semantics everywhere; a counter matches your spec language (“invalid requests must fail **without changing seat count**”, `add-seats`) but can drift if a code path forgets. Also ambiguous: your `PUT /events/:id` overlaps with `add-seats` — can `PUT` set the seat count directly? And there is no remove-seats operation.

➡️ **Yes = store both `capacity` (total seats ever made available) and a `seatsAvailable` counter**, updated in the same transaction as the booking/cancellation that changes it. `POST /add-seats {seats}` is the *only* way to increase seats (positive whole number, increases both fields); `PUT` **cannot** change seat counts; there is no decrease-seats operation in v1.

---

❓ **Q8** - **Event field constraints**: Several unspecified edges bundled — say yes/no per bullet if any differs:
- **Category**: closed enum `concert | conference | sports | theatre` (your examples) vs free text. Enum makes search/filtering well-defined.
- **Event code**: trimmed, upper-cased, unique case-insensitively, format `[A-Z0-9-]{3,20}` say; editable on update but uniqueness enforced against *other* events.
- **Date/time**: a single `startsAt` instant (no `endsAt` in v1), stored UTC, displayed in the viewer’s local timezone. Server “now” decides past/future.
- **Price**: integer minor units (`priceCents ≥ 0`), one fixed currency for the whole system (which one? — say `USD` if you don’t care), free events (`0`) allowed.
- **Past events**: create/update with `startsAt` in the past is rejected.

➡️ **Yes = all five bullets as written** (name the currency if not USD).

---

❓ **Q9** - **Booking rules beyond your text**: Your rules cover validity, snapshot price, owner-only pre-start single cancellation. Unspecified: can one user book the same event multiple times (multiple `Booking` rows)? Is there a per-user/per-event ticket cap? Partial cancellation of a multi-ticket booking? What happens **at exactly** `startsAt`? Do cancelled bookings stay visible in “My Bookings”?

➡️ **Yes =** multiple bookings per user per event allowed; **no per-user cap** in v1; tickets must be a whole number `1..seatsAvailable` (plus your `≥1` rule — no other cap); cancellation is **all-or-nothing for the whole booking** (no partial); at `now ≥ startsAt` booking and cancellation are both closed; cancelled bookings **remain listed** in My Bookings with status `cancelled` (history, not deleted). A later price edit never changes an existing booking’s `totalPriceCents` (= `tickets × priceCents` at booking time).

---

❓ **Q10** - **Deleting/editing an event that has bookings**: Unspecified and dangerous. Options: (a) hard-delete always, cascading bookings away; (b) block `DELETE` when bookings exist; (c) soft-delete the event (new event status you didn’t specify). Editing date/price/code *after* bookings exist is also unspecified.

➡️ **Yes = (b) strict version: `DELETE` returns 409 if the event has *any* booking ever (confirmed or cancelled); otherwise the event and nothing else is removed.** Edits to name/venue/category/code/price/`startsAt` remain allowed after bookings (subject to Q8’s future-date rule), with existing bookings’ price snapshots unchanged. This preserves booking history as the source of truth — flag it now if your intended demo flow requires deleting booked events.

---

❓ **Q11** - **Frontend architecture**: The scaffold is bare Vite+React. Choices: routing (React Router vs hand-rolled state), server state (TanStack Query vs raw `useEffect`/fetch), Tailwind version/setup, auth state (context only, or a state lib), and keeping the existing `frontend/`+`backend/` pnpm split.

➡️ **Yes = keep the pnpm monorepo split; add Tailwind CSS, React Router, and TanStack Query; plain typed `fetch` wrapper for the API; auth held in a React context backed by the Q5 token storage; no global client-state library.** Backend base URL from env (e.g. `VITE_API_URL`). Route-guarding/admin UI placement is a later-round question once roles/token shape are settled.

---

Once you answer, I’ll write the resolved terms into `GLOSSARY.md` (e.g. Event, Booking, EventCode, SeatsAvailable, Capacity — only what we actually settle) and record ADRs where the bar is met. Round 2’s frontier then opens: API error shape/status codes, pagination+sorting for `GET /events`, search semantics (exact vs substring, date/price-range inclusivity), validation failure behaviour per field, seed/demo data, and the real-DB test setup.

---

## User

1: this is an MVP which I want deployed live. Inside this scope I want production-grade engineering, which means a real database, bookings that stay correct under concurrent requests, clean authentication and validation, and solid tests. 

2: TypeScript + Express

3: PostgreSQL, but skip Docker. Keep everything driven by DATABASE_URL and TEST_DATABASE_URL over the standard pg driver. I'll use Neon for dev/test/prod.

4: Drizzle ORM + Drizzle Kit migrations

5: Yes to option (a). use node's built in bcryptjs instead of argon2 so we avoid native build issues with pnpm.

6: yup, registration always creates a regular user, and the first admin is created by an idempotent seed script from env vars

7: yes, plus a db check constraint

8:
- category: add other to the enum as well. (concert | conference | sports | theatre | other)
- yes
- Inject a small clock (now(): Date) instead of calling new Date() directly in services so time-based tests are deterministic.
- currency: Indian Rupee.

9: yes to all of this.

10: yes

11: yes, React Router, TanStack Query, Tailwind CSS, typed fetch wrapper, AuthContext, and VITE_API_URL.

---

## Assistant

All Round 1 decisions noted — Express (not Hono), Neon Postgres via `DATABASE_URL`/`TEST_DATABASE_URL` with no Docker, bcryptjs, INR, injected clock. Writing the resolved glossary terms and the ADRs that clear the bar now, then Round 2.

---

## Assistant

Round 1 settled and recorded. Your overrides noted: Express (not Hono), Neon Postgres via `DATABASE_URL`/`TEST_DATABASE_URL` + `pg` (no Docker), `bcryptjs`, INR, injected `now(): Date` clock for all time checks. One interpretation I’m locking in unless you object: INR money is integer **paise** (₹1 = 100 paise), so API fields will be `pricePaise` / `totalPricePaise`.

Written (uncommitted): `GLOSSARY.md` (User, Admin, Event, EventCode, Category incl. `other`, Capacity, SeatsAvailable, Booking, TicketPrice), plus ADRs `0001` Postgres-on-Neon, `0002` Express+Drizzle, `0003` stateless JWT + seeded admin, `0004` SeatsAvailable counter + check constraint.

## Round 2 — frontier unlocked by Round 1

❓ **Q1** - **Deployment topology**: You want this live with Neon. Options: (a) frontend static on Vercel + Express as a single always-on long-lived Node service (Render/Railway/Fly — tell me which; paid tier, no free-tier spin-down), Neon prod in the region nearest the backend; (b) everything on Vercel including Express as serverless functions — cold starts and `pg` pool-per-invocation pain, at odds with the standard `pg` driver decision; (c) single VM/container for both. Env separation: separate Neon branches/databases for dev/test/prod, each env gets only its own `DATABASE_URL`; `TEST_DATABASE_URL` never points at prod.

➡️ **Yes = (a)**: Vercel frontend, one always-on Express service (name your host), Neon prod/dev/test separated. Vendor for the backend is the one sub-choice I still need from you.

---

❓ **Q2** - **API conventions and status codes**: Proposed bundle:
- JSON camelCase in API (DB stays snake_case); UUID string IDs; timestamps ISO-8601 UTC; money fields `pricePaise`/`totalPricePaise` as integers, no currency field (INR is fixed by the glossary).
- Single resources returned bare; lists as `{ data, page, limit, total, totalPages }`; delete returns `204`.
- Uniform error shape: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`, `details` only for field validation, never stack traces.
- Status map: `400` malformed JSON/validation · `401` missing/invalid/expired token and bad login · `403` non-admin on admin route, non-owner cancelling someone else’s booking · `404` not found · `409` duplicate email/eventCode, insufficient seats, booking/cancelling a started event, already-cancelled booking, deleting an event with any booking · `201` creates (event, booking, register) · `200` login/gets/`PUT`/add-seats/cancel · `204` delete.

➡️ **Yes = this bundle exactly.** Flag any status you’d map differently (common debate: validation `422` vs `400` — I recommend `400` uniformly).

---

❓ **Q3** - **Event reads, search, and booking shape**: Your route list has no `GET /events/:id` — the admin edit page and a booking detail view need *some* single-event read. Proposed:
- **Add** `GET /api/events/:id` (protected, any authenticated user; returns past events too — it’s a point lookup, not a listing).
- `GET /api/events` and `GET /api/events/search`: upcoming only (`startsAt > now`), sorted `startsAt ASC, createdAt ASC`, pagination `page` (default 1) / `limit` (default 20, max 100; invalid → `400`). Sold-out events stay listed (booking disabled in UI).
- Search filters combine with AND: `name` and `venue` case-insensitive **substring**; `category` exact enum value; `from`/`to` ISO instants, both **inclusive** on `startsAt`; `minPricePaise`/`maxPricePaise` inclusive. Inverted ranges → `400`; invalid category → `400`.
- Admins (only) may pass `includePast=true` on both listings to see started events for management; regular users sending it get `403`.
- Booking DTOs embed an event summary `{ id, eventCode, name, venue, category, startsAt, pricePaise }` so My Bookings renders without per-booking fetches. Note this shows the event’s *current* fields if edited later; the booking’s `totalPricePaise` stays snapshotted.

➡️ **Yes = all of the above**, including the added `GET /events/:id`. If substring-vs-prefix search or sort order matters to you, this is where to change it.

---

❓ **Q4** - **Payload validation rules**: Proposed bundle:
- Auth: register/login bodies are exactly `{ email, password }` — **no name field in v1** (users are email-identified). Email trimmed + lowercased, must be a plausible email, unique case-insensitively. Password 8–72 **UTF-8 bytes** (bcrypt silently truncates past 72 — we reject instead). Unknown fields (including a smuggled `role`) are **rejected** (`400`), not ignored.
- Events: create requires all of `eventCode, name, venue, category, startsAt, pricePaise, capacity`. `name` trimmed 1–120 chars, `venue` 1–200, `category` in your 5-value enum, `startsAt` a valid ISO instant **in the future** (per injected clock), `pricePaise` integer ≥ 0, `capacity` integer ≥ 0 (0 = created sold-out, then add-seats). `PUT` is **full replacement** with the same required fields *except* seat fields — `capacity`/`seatsAvailable` in a `PUT` body are rejected; seats change only via `add-seats`.
- Add-seats: `{ seats }` integer ≥ 1. Booking: `{ tickets }` must be a JSON number that is an integer ≥ 1 — strings (`"2"`), booleans, `1.5`, `0`, negatives, missing → `400` with **no** seat change. A structurally valid count exceeding seats available is `409`, not `400` (per Q2).

➡️ **Yes = this bundle.** The two choices to scrutinise: no user `name` field, and full-replacement `PUT` (partial updates would be a different, PATCH-like contract).

---

❓ **Q5** - **Authorisation mechanics**: Proposed bundle:
- JWT signed HS256 with `JWT_SECRET`, algorithm pinned (reject `none`/other algs), claims `sub` = user UUID, `role`, `iat`, `exp` (24h). The `role` claim exists for the frontend’s UX-level guard only.
- Server-side, auth middleware verifies the token **and loads the current user from the DB by `sub`**; authorisation uses the DB role, so a deleted user’s token dies immediately (`401`) and role changes take effect without waiting for expiry. Cost: one PK lookup per protected request — trivial at this scale.
- **Add** `GET /api/auth/me` → `{ id, email, role, createdAt }`, used by the SPA to restore/validate the session on load.
- Register `201` and login `200` both return `{ accessToken, user }` (auto-login after register). Duplicate-email register → `409`; any bad login → generic `401` “Invalid email or password” (no account enumeration via login).

➡️ **Yes = this bundle.**

---

❓ **Q6** - **Transaction design, constraints, indexes**: Proposed bundle:
- Book (one tx): atomic conditional update — `UPDATE events SET seats_available = seats_available − $tickets WHERE id = $id AND seats_available >= $tickets AND starts_at > $now RETURNING price_paise` — then insert the confirmed booking with `totalPricePaise = tickets × price_paise` read in that same statement. Zero rows updated → classify with a follow-up read inside the tx: missing → `404`, started → `409`, insufficient seats → `409`. Contenders serialise on the event row lock the update takes; no explicit `SELECT … FOR UPDATE` needed.
- Cancel (one tx): conditional `UPDATE bookings … SET status='cancelled' WHERE id AND user_id = caller AND status='confirmed' RETURNING tickets, event_id`, then `UPDATE events SET seats_available += $tickets WHERE id AND starts_at > $now`; if the event update fails the whole tx rolls back (booking stays confirmed) and we classify `404` / `403` non-owner / `409` already-cancelled / `409` already-started. Price/date edits racing a booking are serialised by the event row lock, so the snapshot is always consistent.
- Constraints: `events` unique `event_code`, `capacity ≥ 0`, `seats_available` between 0 and `capacity`, `price_paise ≥ 0`; `bookings` `tickets ≥ 1`, `total_price_paise ≥ 0`, status enum `confirmed|cancelled`, FKs to events/users `RESTRICT` (backstop under the Q10 delete-block: a single `DELETE … WHERE NOT EXISTS (bookings)`); `users` unique lowercased email, role enum. Indexes: `bookings(user_id)`, `bookings(event_id)`, `events(starts_at)`. `created_at`/`updated_at` timestamptz, `updated_at` maintained on update.

➡️ **Yes = this bundle.** Alternative was explicit row-locking (`SELECT … FOR UPDATE`) — simpler to reason about, more lock hold time; atomic conditional updates are the production-grade choice I’m recommending.

---

❓ **Q7** - **Tests and quality gates**: Proposed bundle:
- Backend: Vitest + supertest against an app **factory** (`createApp({ db, clock })`, no `listen` in tests). Integration tests run against `TEST_DATABASE_URL` (your separate Neon test DB/branch): global setup applies Drizzle migrations, each test truncates tables, integration files run **serially** (shared DB). Deterministic time via injected fake clock.
- Required concurrency proofs: N parallel bookings for the last seat → exactly one `201`, rest `409`, `seatsAvailable` ends at 0 and the invariant `seatsAvailable = capacity − Σ confirmed tickets` holds; parallel double-cancel → exactly one success, seats restored once; migration-from-empty test.
- Frontend: Vitest + React Testing Library for route guards, sold-out/started booking-button disabling, and cancel-button eligibility. Playwright E2E deferred out of v1.
- Gates in CI (every PR): typecheck, lint, tests, build for both packages; migration drift check (no un-migrated schema changes).

➡️ **Yes = this bundle.** Note the Neon consequence: cloud test DB means slower, network-bound integration tests — accepted in Round 1.

---

❓ **Q8** - **Frontend details**: Proposed bundle:
- Tailwind CSS **v4** (Vite plugin, CSS-first config) rather than v3.
- Routes: `/login`, `/register`, `/events` (dashboard), `/my-bookings`, `/admin/events`, `/admin/events/new`, `/admin/events/:id/edit`. No public pages — unauthenticated visits redirect to `/login`.
- `AuthContext`: token in `localStorage`, user restored via `/auth/me` on mount; `401` from any API call clears auth and redirects to login. Client guards (including admin) are UX only — server remains authoritative.
- Server state via TanStack Query with keys `['events', …]` and `['my-bookings']`; book/cancel/admin mutations invalidate the `events` prefix and `my-bookings`. **No optimistic updates** in v1 — seat counts shown are always server-confirmed.
- Formatting via `Intl` with `en-IN`: currency from paise (÷100), dates in viewer’s local timezone; typed `fetch` wrapper builds the `Authorization` header, sends `VITE_API_URL` base, and maps the Q2 error envelope to a typed `ApiError`.

➡️ **Yes = this bundle** (search-filter URL state is next round, once Q3’s param names are settled).

---

❓ **Q9** - **Configuration, health, seed, logging**: Proposed bundle:
- Backend fails fast at boot on invalid env (validated with Zod): `DATABASE_URL`, `JWT_SECRET` (≥ 32 chars), `PORT`, `CORS_ORIGIN` (the single exact frontend origin; localhost in dev), `NODE_ENV`. `TEST_DATABASE_URL` is test-script-only, never read by the app. `ADMIN_EMAIL`/`ADMIN_PASSWORD` are read only by the seed script.
- `GET /health` unauthenticated: `200 { status: "ok" }` after a DB `SELECT 1`; `503` when the DB is unreachable; no version/env leakage.
- Structured logging with `pino` (JSON in production), global Express error handler mapping domain errors to Q2 codes; passwords/tokens/request bodies are never logged.
- Seed runbook: `seed:admin` is idempotent — creates the admin if the email is absent, leaves an existing admin untouched (never resets its password). Sample-event seeding is a separate explicit dev-only script, never run against prod.

➡️ **Yes = this bundle.** One edge I’m deliberately pushing to Round 3: what the seed does if that email already exists as a *regular* user.

---

Reply per number (a bare “yes to all” works if Q1’s backend host is the only gap — just name the host). Round 3’s frontier then covers: search-filter URL state, admin list UX for past events, the seed-vs-existing-user edge, bcrypt cost factor, booking list ordering, event-edit-after-start behaviour, and the deploy runbook (migration timing vs. backend release).

---

## User

1: yes to optoin (a). Vercel for frontend and Render for the Express backend, with separate Neon branches/DBs for dev/test/prod. Skip the paid tier requirement though, render's free tier is fine for this live deploy (we'll just note cold start wake up in the README).

2: yup, yes to all.

3: yes to all, including GET /api/events/:id.

4: yes to all.

5: yes to all.

6: yes to all.

7: yes to all, with one tweak for ci: use a native postgres service container in github actions for TEST_DATABASE_URL instead of hitting Neon from CI (faster, no CI DB secrets needed, fork-friendly). neon stays my local dev/test/prod DB.

8: Yes to all (just make sure 401 from /api/auth/login shows the form error instead of triggering a logout/redirect loop).

9: Yes to all (keep JWT_EXPIRES_IN configurable with 24h default too).


---

## Assistant

Round 2 recorded with your tweaks — Render free tier (cold-start noted, no paid tier), CI Postgres service container instead of Neon in CI, login-401 must not trigger logout loop, and `JWT_EXPIRES_IN` configurable (24h default). Updating ADR-0001/0003 and adding a deployment ADR, then Round 3.

---

## Assistant

Round 2 recorded. Notes applied: Render **free tier** is accepted (cold-start documented in README, no keep-alive hacks), CI gets a native Postgres service container for `TEST_DATABASE_URL` (Neon stays local dev/test/prod), `JWT_EXPIRES_IN` is configurable with `24h` default, and the login-401 constraint is locked: `401` from `/api/auth/login` (and register) shows a form error and never triggers the logout/redirect path — only `401`s on authenticated calls (e.g. `/auth/me`, protected resources) clear the session. ADR-0001 and ADR-0003 amended; ADR-0005 added for the Vercel/Render deployment.

## Round 3 — remaining frontier

❓ **Q1** - **Search-filter URL state** (dashboard `/events`): Proposed bundle:
- All filters live in the URL query string using the API param names from Round 2 (`name`, `venue`, `category`, `from`, `to`, `minPricePaise`, `maxPricePaise`, `page`); `limit` fixed at 20 in v1 (no UI selector). Back/forward restores filters; page is preserved on reload.
- Text inputs (`name`, `venue`) debounce 300ms before updating the URL; category/date/price apply immediately; **any filter change resets `page` to 1**; “Clear filters” removes all params.
- Date inputs are plain dates and map to the viewer’s local timezone: `from` = local start-of-day, `to` = local end-of-day (23:59:59.999), converted to ISO UTC for the API.
- Price inputs are entered in rupees and converted to paise (×100, rounded) before hitting the API; blank = unbounded; client validates min ≤ max and shows an inline error instead of firing an invalid query (server `400` remains the backstop).

➡️ **Yes = this bundle.**

---

❓ **Q2** - **My Bookings ordering**: `GET /api/bookings/me` was settled for pagination shape but not order. Options: (a) `createdAt DESC` (newest booking first — the booking you just made is on top), (b) event `startsAt` chronological (upcoming first, but months-old past events lead the list), (c) upcoming-confirmed first by `startsAt ASC`, then the rest by `startsAt DESC` (smartest, most complex, and pagination-unfriendly).

➡️ **Yes = (a) plus an optional `status=confirmed|cancelled` filter** (invalid → `400`), deterministic tie-break on `id`. No event-date sorting in v1. The UI derives cancel eligibility per row (`status === 'confirmed' && startsAt > now` at render time), with the server authoritative at click time.

---

❓ **Q3** - **Admin event list**: The Round 2 listings sort `startsAt ASC` only, which is wrong for managing events (oldest past event first, paginated). Proposed amendment:
- Add a `sort` query param (`asc|desc` on `startsAt`, default `asc`, invalid → `400`) to both list endpoints. The public dashboard always uses `asc` (no toggle in v1).
- `/admin/events` calls with `includePast=true&sort=desc` (newest first), reusing the same search filters; server-side pagination stays correct.
- Event DTO gains `hasBookings: boolean` (any booking ever, delivered to all authenticated roles — an aggregate, not sensitive). The admin delete button is disabled with an explanation when true; server `409` remains the backstop.

➡️ **Yes = this bundle** (amends Round 2’s fixed sort).

---

❓ **Q4** - **Started events become immutable**: Proposed bundle:
- `PUT` on an event with `startsAt ≤ now` → `409 EVENT_ALREADY_STARTED`, even for a name-typo fix if submitted after start. Same for `add-seats` on a started event → `409`.
- `DELETE` on a started event follows the existing rule: `409` if any booking ever exists, `204` if none (cleanup of never-booked events still works).
- Editing a *not-yet-started* event with confirmed bookings is allowed for all fields (subject to the future-date rule); price/date/category changes apply going forward, snapshots untouched, no attendee notifications in v1 (no email scope).

➡️ **Yes = this bundle.** The accepted cost: a started event is a fossil record, correctable only in the database by an operator.

---

❓ **Q5** - **Seed script vs. an existing regular user**: If `ADMIN_EMAIL` already belongs to a regular user, options: (a) promote them (the seed becomes a silent privilege-escalation path for anyone who can run it), (b) fail loudly, exit non-zero, promote nobody.

➡️ **Yes = (b)**, with the rest of the seed contract: email normalised (trim/lowercase) and validated by the same rules as registration; password must satisfy the same 8–72-byte rule; existing **admin** → no-op (password never reset by seed, per Round 2); no user → create admin. Operational consequence: run the seed on a fresh prod DB *before* opening registrations, so the collision case is an operator error to resolve manually, never an automatic promotion. Concurrent seed runs are out of scope (operator-run, once).

---

❓ **Q6** - **Auth operational parameters**: Proposed bundle:
- `bcryptjs` **async** `hash`/`compare` (never block the event loop on Render’s limited CPU), cost factor **12** hard-coded as the production default in auth config; the app factory accepts a lower cost (4) injected only by tests so the suite stays fast — production wiring never lowers it.
- `JWT_EXPIRES_IN`: validated at boot against `^\d+[smhd]$` (single unit, e.g. `24h`, `7d`), default `24h`, no maximum enforced (operator-trusted env). Invalid format → fail fast at startup.
- Single `JWT_SECRET` with no `kid`/key rotation in v1: rotating the secret invalidates all tokens (everyone logs in again) — accepted and documented, not engineered around.

➡️ **Yes = this bundle.**

---

❓ **Q7** - **Abuse protection on the public, deployed API**: Proposed bundle:
- `express-rate-limit` with in-memory store (correct for exactly one Render instance; resets on restart/spin-down — accepted): login limited to **10 failed attempts / 15 min / IP** (`skipSuccessfulRequests`, so legitimate logins don’t count), register **5 / hour / IP**. Breach → `429` with the Round 2 error envelope (`RATE_LIMITED`) and a `Retry-After` header. The app factory takes limiter config so tests run unthrottled, plus one dedicated test with a tiny limit.
- `helmet()` defaults on (including removing `X-Powered-By`); `express.json({ limit: '10kb' })` — oversized bodies → `413` in the error envelope, malformed JSON → `400`.
- `trust proxy = 1` (single Render hop) so rate limiting sees the real client IP.
- No general API rate limit in v1 beyond auth (an authenticated user spamming bookings is making real, seat-consuming bookings — a product problem, not yet a code one).

➡️ **Yes = this bundle.**

---

❓ **Q8** - **Deploy/migration runbook**: Proposed bundle:
- Neon: separate branches for prod, dev, and local test. Runtime uses the **pooled endpoint** (`DATABASE_URL` on Render, `pg` pool max 5 for the single instance); migrations and the admin seed use a **direct (non-pooled) `DIRECT_DATABASE_URL`** where available — migration scripts fall back to `DATABASE_URL` locally and in CI (plain Postgres has no pooler).
- Migrations promote in order test → dev → prod. On Render, the start command runs migrations first, then boots the server (`migrate && node …`): single instance, so no concurrent-migration race; a failed migration fails the deploy loudly instead of serving new code on an old schema. Every restart re-checks the migration journal (no-op when current).
- Prod admin seed is a **one-off operator run** from a trusted machine against the prod direct URL *before* the frontend opens to registrations; `ADMIN_*` vars are never set on Render’s runtime (the app doesn’t need them).
- Rollback: redeploy the previous Render version; migrations are forward-only (``down`` migrations are never run against prod), so migrations must stay backward-compatible within a deploy — with a single instance stopping/starting, the window is minimal, and Neon point-in-time restore is the disaster-recovery path (retention per your Neon plan).
- Root `README.md` documents all of it: Neon branch setup, env vars per environment (with `.env.example` files for backend/frontend, secret-free), local dev/test commands (Neon locally, Postgres service in CI), seed commands, Vercel (root `frontend/`, `VITE_API_URL`) and Render (build/start, pooled `DATABASE_URL`, `PORT`) configuration, and the free-tier cold-start warning.

➡️ **Yes = this bundle.**

---

❓ **Q9** - **CORS and Vercel preview deployments**: Refines Round 2’s single `CORS_ORIGIN` into `CORS_ORIGINS` (comma-separated exact origins). Proposed: prod Vercel domain + `http://localhost:5173` (dev) allowlisted; `credentials: false` (Bearer tokens, no cookies); methods `GET/POST/PUT/DELETE/OPTIONS`, headers `Authorization`/`Content-Type`; preflight handled before auth. **Vercel preview deployments are not allowlisted in v1** — their API calls are CORS-blocked, so previews are visual-only. A `*.vercel.app` wildcard was rejected: it would let anyone’s Vercel site call the API from a browser and invites token-entry phishing confusion.

➡️ **Yes = this bundle.**

---

❓ **Q10** - **Postgres version pinning**: CI’s service container should run the **same major version** as your prod Neon branch (dialect/behaviour drift between local, CI, and prod is exactly what the container is meant to prevent), pinned exactly in the workflow (no floating `latest`). I don’t know your Neon branch’s major version.

➡️ **Yes = pin CI to match prod Neon’s major** (tell me the number if you know it — likely 17 — otherwise the implementation ticket checks the Neon dashboard and records the exact pin in CI config and README).

---

A bare “yes to all” (plus your Neon Postgres major for Q10) closes the frontier as I see it. Anything you answer differently reshapes its branch and I’ll re-ask the affected downstream questions before we consolidate the final spec and ticket breakdown.

---

## User

Yes to all (Q1–Q10), with two tiny notes:

- Q7: Bump the register rate limit to 25 / hour / IP (instead of 5 / hour) so manual QA or reviewers testing from a shared IP don't accidentally hit a 429, while still enforcing real rate limiting.
- Q10: I'll confirm the exact Neon Postgres major version when setting up the Neon project and pin the CI service container to match in the first ticket.


---

## Assistant

All accepted — register limit is 25/hr/IP, and the exact Neon Postgres major gets pinned in the first ticket. Verifying the docs on disk before I close out the grill.

---

## Assistant

## Shared understanding — grill closed

Frontier is empty, with **one deferred fact** (not a design fork): the exact Neon Postgres major version, to be checked in the Neon dashboard and pinned to the CI Postgres service container in the first ticket.

### Product & domain
- MVP deployed live, production-grade engineering: real DB, concurrency-safe bookings, clean auth/validation, solid tests.
- No payment gateway (price recorded/snapshotted only), no email flows, no waitlist, no QR e-tickets, no money refunds — cancellation restores seats only.
- Money is integer **paise**, currency fixed **INR** (`pricePaise`, `totalPricePaise`). Categories: `concert | conference | sports | theatre | other`. Event codes trimmed/uppercased, unique case-insensitively. Single `startsAt` instant, stored UTC, displayed local; create/edit requires a future start.
- **Capacity** (total seats ever) + **SeatsAvailable** counter, DB check `0 ≤ seats_available ≤ capacity`, mutated only transactionally with booking/cancel/add-seats. `PUT` cannot touch seat counts; add-seats is the only increase path.
- Bookings: multiple per user per event allowed, no per-user cap, whole-number tickets ≥ 1, all-or-nothing cancel, owner-only, pre-start only, once only; cancelled bookings stay visible in My Bookings; `totalPricePaise` snapshotted at booking time.
- Started events are immutable (`PUT`/add-seats → `409 EVENT_ALREADY_STARTED`); `DELETE` → `409` if *any* booking ever exists. Editing a not-yet-started booked event is allowed; snapshots unaffected.

### Backend & data
- TypeScript + **Express**, **Drizzle** ORM + Kit migrations, standard `pg` driver.
- Postgres on **Neon**: separate dev/test/prod branches locally; no Docker. **CI uses a GitHub Actions Postgres service container** for `TEST_DATABASE_URL` (faster, no CI secrets, fork-friendly), pinned to the Neon prod major version.
- Booking/cancel via atomic conditional updates inside transactions (classify zero-row outcomes as `404`/`403`/`409`); constraints and indexes as settled in Round 2 Q6, including FK `RESTRICT` backstopping the delete rule.
- API conventions: camelCase JSON, UUID IDs, ISO-8601 UTC, bare single resources, `{ data, page, limit, total, totalPages }` lists, `204` deletes, uniform `{ error: { code, message, details? } }`, status map `400/401/403/404/409` as agreed. Added routes beyond your original list: `GET /api/events/:id` and `GET /api/auth/me`.
- Listings: upcoming-only by default, `startsAt ASC` (new ties `createdAt ASC`); admin-only `includePast=true`; `sort=asc|desc` amendment for the admin list. Search filters AND-combined (substring name/venue, exact category, inclusive date/price ranges, inverted ranges → `400`). Event DTO includes `hasBookings`. My Bookings: `createdAt DESC`, optional `status` filter.
- Validation: strict bodies (unknown fields rejected, incl. smuggled `role`); register/login are `{ email, password }` only (no name field); password 8–72 UTF-8 bytes; `PUT` is full replacement except seat fields; tickets must be a JSON integer (invalid → `400` unchanged, over-availability → `409`).
- Injected `now(): Date` clock everywhere time matters — no direct `new Date()` in services.

### Auth
- Stateless Bearer JWT only (HS256, pinned alg), `sub` + `role` claims, expiry via `JWT_EXPIRES_IN` (validated `^\d+[smhd]$`, default `24h`), no refresh/revocation; SPA holds it in `localStorage`. Server loads the user from DB per request and authorises from the DB role.
- `bcryptjs` async, cost **12** in production, cost 4 injected only in tests.
- Registration always creates a regular user and auto-logs in (`201 { accessToken, user }`); duplicate email → `409`; bad login → generic `401`. **Login/register `401`s show a form error and never trigger logout/redirect** — only authenticated-call `401`s clear the session.
- Admin seed: idempotent, never resets an existing admin’s password, and **fails loudly without promoting** if the email belongs to a regular user. Run on fresh prod before registrations open.

### Frontend
- React Router, TanStack Query, Tailwind CSS v4, typed `fetch` wrapper, `AuthContext` restored via `/auth/me`; client guards are UX-only. Routes: `/login`, `/register`, `/events`, `/my-bookings`, `/admin/events`, `/admin/events/new`, `/admin/events/:id/edit`.
- No optimistic updates; mutations invalidate `events` + `my-bookings`. Search filters live in the URL (300ms debounce on text, page resets to 1 on change, local-day date mapping, rupee inputs converted to paise). `Intl` `en-IN` formatting for dates and INR.

### Deployment & operations
- Frontend static on **Vercel**; backend one always-on Express service on **Render free tier** — cold starts accepted and documented in the README, no keep-alive hacks.
- Runtime uses Neon’s pooled endpoint (`pg` pool max 5); migrations/seed use direct `DIRECT_DATABASE_URL` (fallback to `DATABASE_URL` locally/CI). Render start command migrates-then-boots; promotion order test → dev → prod; prod admin seed is a one-off operator run, `ADMIN_*` never on Render runtime. Forward-only migrations; rollback = previous Render version, disaster recovery = Neon PITR.
- `CORS_ORIGINS` exact allowlist (prod Vercel domain + localhost), `credentials: false`; Vercel previews are visual-only (CORS-blocked) in v1.
- Fail-fast env validation (`JWT_SECRET` ≥ 32 chars, `CORS_ORIGINS`, `PORT`, `NODE_ENV`, …); `GET /health` with DB ping; `helmet()`, 10kb JSON body limit (`413` envelope), `trust proxy = 1`, `pino` logging with no secrets/bodies logged.
- Rate limiting (in-memory, single instance): login **10 failed / 15 min / IP**, register **25 / hour / IP** (your bump), `429` envelope + `Retry-After`.
- Tests: Vitest + supertest against an app factory, fake clock, migrations applied to a fresh DB, serial integration against the test DB, concurrency proofs (last-seat race, double-cancel race, `seatsAvailable = capacity − Σconfirmed` invariant), frontend RTL tests for guards/disabled states/cancel eligibility; CI gates typecheck + lint + test + build. Playwright deferred out of v1.

### Docs written this session (all uncommitted)
- `GLOSSARY.md` — User, Admin, Event, EventCode, Category, Capacity, SeatsAvailable, Booking, TicketPrice.
- `docs/adr/0001` Postgres on Neon (incl. CI service-container amendment) · `0002` Express + Drizzle stack · `0003` Stateless JWT + seeded admin (incl. configurable expiry) · `0004` SeatsAvailable counter · `0005` Vercel/Render deployment.

**Confirm this consolidation matches your understanding**, and the next step — on your say-so — is turning it into the spec as small vertical GitHub issues (per `AGENTS.md`, no implementation in one jump).

---

## User

great, this consolidation matches everything we decided.

now,
1. Commit GLOSSARY.md and "docs/adr/*" first (following our commit format in AGENTS.md).
2. Then run `/to-spec` to publish the spec, and after I review it we'll run `/to-tickets` to break it into around 8-10 vertical slices (starting with a walking skeleton: Express app factory, Drizzle + Postgres setup, `/health` TDD slice, and GitHub Actions CI).

---

## Assistant

Confirmed. Committing the grill docs first (only `GLOSSARY.md` + `docs/adr/*`, in the AGENTS.md format), then I’ll load `/to-spec` and publish.

---

## Assistant

Git collapsed the double blank line before the trailer — amending with verbatim cleanup to match AGENTS.md exactly.

---

## Assistant

Committed as `38b5039` (verified the double blank line before the trailer). Now publishing the spec — first checking the GitHub target, labels, and for any existing spec issue.

---

## Assistant

Done both steps:

1. **Committed the grill docs** — `38b5039 docs: record event booking domain glossary and architecture decisions`, containing only `GLOSSARY.md` and `docs/adr/0001–0005` (verified the exact two blank lines before the `Co-authored-by: OpenCode` trailer). The commit is local on `main`, not pushed; your pre-existing `AGENTS.md` modification was left untouched.

2. **Published the spec** — [Spec: Event Ticket Booking System (MVP) #1](https://github.com/darshil-here/event-ticket-booking-system/issues/1), labelled `ready-for-agent`, using the `/to-spec` template (Problem, Solution, 47 User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes). Testing seams are the ones you approved in Round 2: HTTP integration through the app factory with injected clock/DB as the primary seam, frontend component tests as secondary — flag them in review if you want different seams.

Stopped here per your sequencing. After you’ve reviewed #1, say the word and I’ll run `/to-tickets` to break it into ~8–10 vertical slices starting with the walking skeleton (app factory, Drizzle/Postgres setup, `/health` TDD slice, GitHub Actions CI with the Postgres service — including pinning the Neon major version you confirm at setup).

---

## User

I've reviewed the published spec, looks good to me. giving you the green light. push main to origin, and run /to-tickets targeting around 8-10 vertical slices starting with the walking skeleton and CI.


---

## Assistant

Green light received. Pushing `main` first, then loading `/to-tickets` to break spec #1 into vertical slices.

---

## Assistant

Pushed — `main` now at `f3bf47b` on origin (your AGENTS.md co-author email fix rode along). Fetching spec #1 in full to draft the slices.

---

## Assistant

Pushed: `main` is up to date on origin at `f3bf47b` (the docs commit plus your AGENTS.md co-author-email fix that landed concurrently). Spec #1 fetched — no comments on it.

Per the `/to-tickets` process, here’s the proposed breakdown for your approval **before** I publish anything. Nine tracer-bullet slices, each demoable end-to-end:

1. **Walking skeleton: boot, health, and CI**
   - **Blocked by:** None (can start immediately)
   - **Delivers:** Express app factory with fail-fast env validation, error envelope, and security/body-limit middleware; Drizzle + `pg` wired to Postgres; `GET /health` proving DB reachability (including degraded behaviour); GitHub Actions CI with a pinned Postgres service container running lint/typecheck/tests/build. Demoable as: service boots against a real DB, health reports accurately, CI is green. Includes confirming the Neon Postgres major version and pinning CI to it.

2. **Authentication and protected app shell**
   - **Blocked by:** #1
   - **Delivers:** Register/login/logout/me end to end — users schema, `bcryptjs` (cost 12), configurable JWT expiry, DB-authoritative roles, generic login errors, auth rate limits (10 failed logins/15 min, 25 registers/hour/IP), idempotent admin seed that never promotes an existing regular user. Frontend: Tailwind v4 setup, login/register pages, `AuthContext` with session restore, login-`401` handling that shows form errors instead of redirect loops, protected-route shell. Demoable as: register → auto-login → protected shell; seeded admin signs in; wrong password errors cleanly.

3. **Event catalogue: create, discover, and search**
   - **Blocked by:** #2
   - **Delivers:** Events schema (Capacity, SeatsAvailable, check constraints, indexes); admin creates an Event (unique EventCode, Category enum, future start, paise price, capacity) via API and admin form; users browse the upcoming dashboard sorted soonest-first with URL-synced combined search/filters (name, venue, category, local-day date range, rupee price range), pagination, an event detail view, and sold-out events visible but unbookable; admin list shows all events newest-first (`includePast`, `hasBookings`). Demoable as: admin creates an event, a regular user finds and filters to it.

4. **Event management: edit, add seats, delete**
   - **Blocked by:** #3
   - **Delivers:** Full-replacement edit of not-yet-started events (duplicate-code conflicts, future-date rule), add-seats (the only capacity increase path, main remedy for sold-out events), and deletion only when no Booking exists — with started events fully immutable and the admin UI disabled states reflecting all of it. Runs **in parallel with #5** by design.

5. **Booking seats for an Event**
   - **Blocked by:** #3 (not #4 — booking only genuinely needs events to exist)
   - **Delivers:** Transactional booking via atomic conditional seat decrement with price snapshot; invalid counts and over-availability change nothing; past/sold-out rejection; dashboard booking flow with total-price preview, server-confirmed seat counts (no optimistic updates), and error display. Includes the last-seat concurrency proof: parallel bookings, exactly one winner, seat invariant intact.

6. **My Bookings and cancellation**
   - **Blocked by:** #5
   - **Delivers:** Newest-first booking history with status filter and embedded event summaries; whole-booking cancellation that is owner-only, pre-start-only, and once-only, restoring seats transactionally (double-cancel race restores exactly once); cancelled bookings retained in history. Demoable as: book → appears in My Bookings → cancel → seats return on the dashboard.

7. **Production hardening and observability**
   - **Blocked by:** #4 and #6 (audit needs the full API surface)
   - **Delivers:** Structured `pino` logging with no secrets/bodies, complete CORS origin handling, proxy-aware rate-limit correctness, pool sizing, health-check degradation behaviour, and envelope correctness for malformed/oversized requests — verified by tests across all endpoints, fixing whatever the audit surfaces.

8. **Live deployment and operator runbook**
   - **Blocked by:** #7
   - **Delivers:** Frontend on Vercel and backend on Render free tier against the prod Neon branch (pooled runtime connection, migrate-then-boot start, direct connection for migrations/seed), production admin seeded by the operator before registrations open, CORS_ORIGINS/VITE_API_URL wiring, secret-free env examples, and the README runbook including the cold-start note. Demoable as: the real URLs serve register → create event → book → cancel.

9. **Final acceptance verification**
   - **Blocked by:** #8
   - **Delivers:** Full-suite CI green, migrations proven from an empty database, and a live end-to-end smoke pass over the spec’s user stories (auth, catalogue, booking race on the deployed instance, cancellation, admin management); only blockers found by the pass are fixed in this ticket.

Three questions before I publish (as sub-issues of #1 with native blocking edges and the `ready-for-agent` label):

- Does this granularity feel right — anything too coarse (I’d watch #3) or too fine (#9)?
- Are the blocking edges right, particularly #5 depending only on #3 so #4/#5 can run in parallel?
- Should any tickets be merged or split further — e.g. merge #7 into #8, or split #3’s search work out?

My recommendation: approve as-is.

---

## User

The structure is good. Make three changes before publishing.

1. Fix the bookings dependency. Ticket #3 mentions hasBookings, and ticket #4 enforces "cannot delete an event with bookings" and requires that edits preserve booking price snapshots. Neither can be implemented or tested before the bookings table exists in ticket #5. Make hasBookings and Event Management (edit, add seats, delete) depend on the Booking slice instead of running in parallel with it. This avoids stubs and later rework.

2. Split #3 into two smaller slices.
- Event catalogue: create, list, and detail. It covers the events schema, POST /api/events, GET /api/events, GET /api/events/:id, admin create and list, and the user's upcoming-events dashboard with pagination.
- Event search and URL-synced filters. This slice is blocked by the catalogue slice. It covers GET /api/events/search mounted before /:id, combined filters, URL state, debounce, and local-day and rupee mapping. It can run in parallel with Booking.

3. Merge #7, #8, and #9. Move pino, CORS_ORIGINS, trust proxy, and pg pool sizing into #1, which already holds the Express app factory, helmet, body limits, and error envelope. Merge #8 and #9 into one final ticket, "Live deployment, operator runbook, and acceptance verification". It includes the migration-from-empty check and the live smoke pass.

Go ahead and publish the 8 tickets with these changes.

---

## Assistant

Applying all three changes and publishing 8 tickets. First checking `gh` native sub-issue/blocking support, then creating them in dependency order.

---

## Assistant

All 8 published. Verifying sub-issue linkage and blocking edges now.

---

## Assistant

Done. `main` pushed to origin (`f3bf47b`), and 8 tickets published as sub-issues of [spec #1](https://github.com/darshil-here/event-ticket-booking-system/issues/1), all labelled `ready-for-agent`, with your three changes applied and verified against GitHub’s native blocking edges:

| # | Ticket | Blocked by |
|---|---|---|
| [#2](https://github.com/darshil-here/event-ticket-booking-system/issues/2) | Walking skeleton: boot, health, and CI — now also holds `pino`, `CORS_ORIGINS`, trust-proxy, and `pg` pool sizing | — |
| [#3](https://github.com/darshil-here/event-ticket-booking-system/issues/3) | Authentication and protected app shell | #2 |
| [#4](https://github.com/darshil-here/event-ticket-booking-system/issues/4) | Event catalogue: create, list, and detail (no search/`hasBookings` yet) | #3 |
| [#5](https://github.com/darshil-here/event-ticket-booking-system/issues/5) | Event search and URL-synced filters (`/search` routed before `/:id`) | #4 |
| [#6](https://github.com/darshil-here/event-ticket-booking-system/issues/6) | Booking seats for an Event (bookings table + transaction + race proof) | #4 |
| [#7](https://github.com/darshil-here/event-ticket-booking-system/issues/7) | My Bookings and cancellation | #6 |
| [#8](https://github.com/darshil-here/event-ticket-booking-system/issues/8) | Event Management: edit, add seats, delete (`hasBookings` computed from real bookings; edits preserve price snapshots) | #5, #6 |
| [#9](https://github.com/darshil-here/event-ticket-booking-system/issues/9) | Live deployment, operator runbook, and acceptance verification (migration-from-empty + live smoke pass) | #5, #7, #8 |

Notes:
- #5 and #6 run in parallel after #4, as you specified; #8 joins both because its admin list consumes #5’s `includePast`/sort capabilities on top of #6’s bookings — so no stubs anywhere.
- Frontier right now is exactly one ticket: **#2**, the walking skeleton.

Say the word when you want me to start #2 (TDD: failing `/health` integration test first, implementation in a separate commit, per `AGENTS.md`).
