# PostgreSQL on Neon as the system of record

We will store all data in PostgreSQL hosted on Neon, reached through `DATABASE_URL` (and `TEST_DATABASE_URL` for tests) using the standard `pg` driver, with no Docker-managed local database. Postgres gives us transactional seat updates and database-enforced uniqueness and invariants for concurrent bookings; SQLite was rejected for its single-writer contention under concurrent booking load, and MongoDB for awkward counter transactions. A consequence is that local development requires a Neon database or branch; CI instead runs the same Postgres engine in a GitHub Actions service container for `TEST_DATABASE_URL`, which is faster, needs no CI database secrets, and works for forks.

## Considered Options

- **SQLite**: simplest local setup, but write locking makes correct concurrent seat decrements painful.
- **MongoDB**: flexible documents, but the seat-counter invariant crosses documents and transactions are a poor fit.
