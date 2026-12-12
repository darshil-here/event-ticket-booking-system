import { defineConfig } from "drizzle-kit";

// Migrations use a direct (non-pooled) Neon connection when available,
// falling back to the main connection locally and in CI.
const url =
  process.env.DIRECT_DATABASE_URL ??
  process.env.DATABASE_URL ??
  process.env.TEST_DATABASE_URL;

if (!url) {
  throw new Error(
    "drizzle-kit needs DIRECT_DATABASE_URL, DATABASE_URL, or TEST_DATABASE_URL to be set",
  );
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
});
