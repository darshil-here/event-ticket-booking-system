# Frontend

React + TypeScript + Vite SPA with Tailwind CSS v4 and React Router. The app
shell is protected: unauthenticated visits redirect to `/login`, the admin
area (`/admin`) is additionally guarded for admins, and the session restores
from the stored bearer token via `GET /api/auth/me` on load. The server
remains authoritative for authorisation — client guards are a convenience.

## Configuration

Copy `.env.example` to `.env` as needed. `VITE_API_BASE_URL` defaults to
`http://localhost:3000`.

## Commands

```sh
pnpm dev       # http://localhost:5173 (backend must allow this origin)
pnpm test      # Vitest + React Testing Library (jsdom)
pnpm build
pnpm lint
pnpm typecheck
```
