import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface PackageJson {
  scripts?: Record<string, string>;
}

const pkg = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../package.json", import.meta.url)),
    "utf8",
  ),
) as PackageJson;

describe("deployment start command", () => {
  it("runs migrations before booting the server", () => {
    const start = pkg.scripts?.start ?? "";
    expect(start).toContain("drizzle-kit migrate");
    expect(start.indexOf("drizzle-kit migrate")).toBeLessThan(
      start.indexOf("dist/server.js"),
    );
  });
});
