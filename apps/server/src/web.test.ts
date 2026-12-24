import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { loadConfig } from "./config";
import { withoutApi } from "./web";

describe("one process for the pages and the data", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-web-"));
  let app: FastifyInstance;
  beforeAll(async () => {
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>Атлас</title>");
    writeFileSync(join(dir, "assets/main-abc123.js"), "console.log(1)");
    writeFileSync(join(dir, "assets/main-abc123.js.br"), "packed");
    app = buildApp({ config: { ...loadConfig({}), webDir: dir } });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true });
  });

  it("gives out the page, asked about every time, and files that never change", async () => {
    const page = await app.inject({ url: "/" });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Атлас");
    expect(page.headers["cache-control"]).toBe("no-cache");
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    const file = await app.inject({ url: "/assets/main-abc123.js", headers: { "accept-encoding": "br" } });
    expect(file.headers).toMatchObject({ "content-encoding": "br" });
    expect(file.headers["cache-control"]).toContain("immutable");
    expect(file.body).toBe("packed");
  });

  it("knows the files of a build that came after the start", async () => {
    writeFileSync(join(dir, "assets/main-def456.js"), "console.log(2)");
    expect((await app.inject({ url: "/assets/main-def456.js" })).statusCode).toBe(200);
    expect((await app.inject({ url: "/assets/main-gone.js" })).statusCode).toBe(404);
  });

  it("answers the calls of the web app under /api", async () => {
    expect((await app.inject({ url: "/api/health" })).json()).toMatchObject({ status: "ok", devMode: false });
    const refused = await app.inject({
      method: "POST",
      url: "/api/location",
      payload: { lat: 50, lng: 30, source: "simulator" },
    });
    expect(refused.json()).toMatchObject({ error: "simulator_disabled" });
    expect((await app.inject({ url: "/api/nothing" })).statusCode).toBe(404);
    expect((await app.inject({ url: "/../package.json" })).statusCode).toBe(404);
  });

  it("touches only addresses under /api", () => {
    expect(["/api/me?a=1", "/api", "/api?x", "/apiary", "/"].map(withoutApi)).toEqual([
      "/me?a=1",
      "/",
      "/?x",
      "/apiary",
      "/",
    ]);
  });

  it("says what to do when there is no build", () => {
    expect(() => buildApp({ config: { ...loadConfig({}), webDir: join(dir, "nowhere") } })).toThrow(/build/);
  });
});
