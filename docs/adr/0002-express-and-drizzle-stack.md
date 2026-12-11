# TypeScript backend with Express and Drizzle

The backend will be TypeScript on Express, using Drizzle ORM with Drizzle Kit migrations over the `pg` driver. This keeps one language across the pnpm workspace, uses the familiar Express middleware model for JWT route protection, and gives typed queries with explicit transactions where booking and cancellation must update seats and bookings atomically. Hono and NestJS were considered and set aside — Hono for ecosystem familiarity, NestJS as disproportionate for this size — as were Prisma (heavier generated runtime) and raw SQL (no type safety).

## Considered Options

- **Hono**: lightweight and modern, but Express is the more familiar default for this codebase.
- **NestJS**: structured, but dependency-injection boilerplate is overkill for this API surface.
- **Prisma**: good developer experience, but a heavier client/runtime than Drizzle for explicit transaction control.
- **Raw SQL via `pg`**: transparent, but loses compile-time schema safety.
