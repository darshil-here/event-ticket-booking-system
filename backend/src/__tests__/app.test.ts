import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers/testApp.js";
import { applyMigrations } from "./helpers/testDb.js";

describe("app factory foundations", () => {
  let app: ReturnType<typeof createTestApp>["app"];
  let pool: ReturnType<typeof createTestApp>["pool"];

  beforeAll(async () => {
    ({ app, pool } = createTestApp());
    await applyMigrations(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates an app without listening on a port", () => {
    // supertest(app) drives the app in-process; if the factory listened,
    // this suite would need a real port. The factory returns an Express app.
    expect(typeof app).toBe("function");
    expect(app.get("trust proxy")).toBe(1);
  });

  it("applies helmet headers", async () => {
    const res = await request(app).get("/health").expect(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBeTruthy();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows only the exact CORS_ORIGINS with credentials disabled", async () => {
    const allowed = await request(app)
      .get("/health")
      .set("Origin", "http://localhost:5173")
      .expect(200);
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173",
    );
    expect(allowed.headers["access-control-allow-credentials"]).not.toBe("true");

    const denied = await request(app)
      .get("/health")
      .set("Origin", "https://evil.example.com")
      .expect(200);
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("handles preflight before other handling for allowed origins only", async () => {
    const allowed = await request(app)
      .options("/health")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "GET")
      .expect(204);
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173",
    );
    expect(allowed.headers["access-control-allow-methods"]).toContain("GET");

    const denied = await request(app)
      .options("/health")
      .set("Origin", "https://evil.example.com")
      .set("Access-Control-Request-Method", "GET")
      .expect(204);
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("returns the standard envelope with 400 for malformed JSON", async () => {
    const res = await request(app)
      .post("/health")
      .set("Content-Type", "application/json")
      .set("Authorization", "Bearer sentinel-token-value")
      .send('{"bad": "sentinel-body-value",')
      .expect(400);

    expect(res.body).toEqual({
      error: {
        code: "malformed_json",
        message: expect.any(String),
      },
    });
    expect(JSON.stringify(res.body)).not.toContain("sentinel-body-value");
    expect(JSON.stringify(res.body)).not.toContain("sentinel-token-value");
  });

  it("returns the standard envelope with 413 for JSON bodies over 10kb", async () => {
    const res = await request(app)
      .post("/health")
      .set("Content-Type", "application/json")
      .send({ data: "x".repeat(11_000) })
      .expect(413);

    expect(res.body).toEqual({
      error: {
        code: "payload_too_large",
        message: expect.any(String),
      },
    });
  });

  it("returns the standard envelope with 404 for unknown routes", async () => {
    const res = await request(app).get("/does-not-exist").expect(404);
    expect(res.body).toEqual({
      error: {
        code: "not_found",
        message: expect.any(String),
      },
    });
  });
});
