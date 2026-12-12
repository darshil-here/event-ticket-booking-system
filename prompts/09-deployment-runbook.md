# Issue #9 deployment runbook

**Session ID:** ses_d9450928effe7HRWKF6dV52rd2
**Created:** 12/13/2026, 12:46:29 AM
**Updated:** 12/13/2026, 12:59:48 AM

---

## User

/implement darshil-here/event-ticket-booking-system#9

sidenotes:
- rename the branch in this worktree to feat/9-deployment-runbook
- copy backend/.env from /Users/darshil/dev1/event-ticket-booking-system/backend/.env (keep it gitignored) so the local tests run
- I already deployed everything and ran the one-time prod admin seed locally (no `ADMIN_*` vars on Render):
  - frontend: https://event-ticket-booking-system-ochre.vercel.app
  - backend: https://event-ticket-booking-system-h9p8.onrender.com
- one quick thing I hit during deploy: `frontend/src/api/client.ts` currently reads `VITE_API_BASE_URL`, while issue #9 mentions `VITE_API_URL`. I have both set on Vercel right now so prod won't break either way, align the code and README on `VITE_API_URL` so everything matches the issue cleanly
- also check what we still need repo side for prod: SPA route rewrites in `frontend/vercel.json` (so refreshing `/admin` or `/my-bookings` doesn't 404 on Vercel), `DIRECT_DATABASE_URL` fallback on migrate/seed, `trust proxy` / proxy-aware rate limiting behind Render, empty-DB migration check in CI, and the full operator runbook in the root README
- run the non-secret live checks (`/health`, CORS, proxy-aware rate limiting) against the deployed URLs, stick to AGENTS.md, and open a PR closing #9 once CI is green

---

## Assistant

Aligning the deploy config and finishing issue #9 — setting up the branch, env, and prod checks.

---

## Assistant

I've mapped issue #9 against the repo. Gaps to close: `VITE_API_BASE_URL` → `VITE_API_URL`, migrate-then-boot start (currently bare `node dist/server.js`), missing `frontend/vercel.json` SPA rewrites, and the README runbook is only partial. Already in place: `trust proxy` + per-IP limiter with tests, `DIRECT_DATABASE_URL` fallback in `drizzle.config.ts`/`seed.ts`, and CI's empty-DB migrate step on `postgres:18`.

Setting up the branch and local env first.

---

## Assistant

Branch and env are set, deps installed, and prod `/health` is already warm: `200 {"status":"ok","database":"ok"}`. Now the CORS and frontend checks.

---

## Assistant

RED confirmed — request went to `localhost:3000` instead of the stubbed `VITE_API_URL`. Committing the failing test alone, per AGENTS.md.

---

## Assistant

Precedent stores two empty lines (`.\n\n\nCo-authored…`); git's default cleanup collapsed mine to one. Amending the RED commit with verbatim cleanup, and using that for every commit from here.

---

## Assistant

GREEN: 130/130 frontend tests pass, typecheck and lint clean. Committing slice 1.

---

## Assistant

Slice 2 RED confirmed on both sides. Committing the failing tests, then GREEN.

---

## Assistant

`jsdom` gives `import.meta.url` an http scheme, so `readFileSync` rejects it — this file needs the node environment. Fixing the test and amending the RED commit (still unpushed) so the phases stay clean:

---

## Assistant

The shared setup assumes jsdom (`localStorage`). Cleaner fix: keep the default environment and resolve `vercel.json` from the package working directory. Rewriting the test, then redoing the RED commit cleanly via soft reset.

---

## Assistant

RED now fails for the right reason (missing file) and passes with it. Running the affected checks, then committing GREEN.

---

## Assistant

Typecheck rejects Node APIs in the browser package (tsconfig limits ambient types to `vite/client`). Switching the test to Vite's `?raw` import — no Node types needed — and redoing the RED commit once more.

---

## Assistant

Lint and typecheck pass. No local Postgres binaries, so the empty-DB proof rests on CI's `postgres:18` service (already wired). Running the full test suite against the real Neon test branch now.

---

## Assistant

Backend: 236/236 integration tests pass against the real Neon test branch. Now the builds, then the migrate-then-boot start smoke.

---

## Assistant

Start smoke passes — log shows `migrations applied successfully!` before `backend listening`, health OK, clean shutdown. Local verification is complete; now the live proxy-aware rate-limit probe (fake-account failures only, no prod data created).

---

## Assistant

Attempt 11 returned `401`, not `429` — the spoofed header changed the bucket, or requests split across IP families. Running a discriminating probe with the egress IP printed per attempt.

---

## Assistant

429s are enforced and a different spoofed `X-Forwarded-For` still got `429` (spoof-resistant ✓), but one `401` amid the 429s suggests a restart or overlapping instances behind Render's proxy. One short characterization probe to pin that down:

---

## Assistant

Diff is clean (the one grep hit is a placeholder in the README example). Pushing and opening the PR.

---

## Assistant

PR #17 is open. Waiting on CI.

---

## Assistant

All checks pass — both `ci` runs green (the empty-DB migration step included), plus the Vercel preview build. Final verification of the PR's closing keyword:

---

## Assistant

Done. **PR #17 is open and CI is green** — it closes #9 on merge: https://github.com/darshil-here/event-ticket-booking-system/pull/17

**Setup**
- Branch `feat/9-deployment-runbook` created in this worktree; `backend/.env` copied from your dev1 checkout and confirmed gitignored (working tree clean, no secrets in the diff).

**Changes (5 commits, TDD-phase separated per AGENTS.md)**
1. `test` → `feat`: `VITE_API_BASE_URL` renamed to `VITE_API_URL` in `frontend/src/api/client.ts`, `frontend/.env.example`, `frontend/README.md`, root `README.md` (new test pins the env behaviour incl. trailing-slash trimming; localhost default unchanged).
2. `test` → `feat`: backend `start` is now `drizzle-kit migrate && node dist/server.js` (failed migration fails the Render deploy), new `frontend/vercel.json` SPA rewrites, new root `render.yaml` blueprint (`sync: false` secrets, no `ADMIN_*`).
3. `docs`: full operator runbook in the root README — Neon branches/pooled-vs-direct, Vercel + Render config with prod env tables, seed ordering, CORS/preview visual-only behaviour, rollback vs Neon PITR, cold-start, and post-deploy smoke journeys.

**Verified already-in-place (no change needed):** `trust proxy: 1` + per-IP limiter, `DIRECT_DATABASE_URL` fallback in migrate/seed, and CI's empty-DB migrate step on `postgres:18` (it ran green).

**Live checks (non-secret)**
- `/health` → `200 {"status":"ok","database":"ok"}`; CORS allows the exact prod origin only, preflight correct; deployed bundle contains the backend URL.
- **Found a real prod bug:** direct loads of `/admin`, `/my-bookings`, `/login`, `/events/:id` currently 404 on Vercel — fixed by `vercel.json` in this PR; please confirm after merge when Vercel redeploys.
- Rate limiting: 10 failed logins (fake account) → `429` enforced; spoofed `X-Forwarded-For` did not bypass it. One transient `401` amid `429`s during probing suggests a brief restart/rollover; 9/9 follow-ups were `429`. The limiter is per-instance by design — keep Render at 1 instance (the blueprint default).

**Local verification:** lint + typecheck pass; backend 236/236 tests against the real Neon test branch; frontend 131/131; both builds pass; start smoke showed `migrations applied successfully!` before `backend listening` with `/health` ok.

Per your non-secret constraint I skipped the mutating prod journey smoke (register/book/cancel); the `SMOKE-`-data steps are in the runbook and the PR. Post-merge checklist is in the PR body (verify `/admin` serves, Render log shows migrate-before-listen, optionally delete the legacy VITE var on Vercel).
