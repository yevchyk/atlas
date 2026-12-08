import { describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { loadConfig } from "./config";

describe("GET /health", () => {
  it("answers ok", async () => {
    const app = buildApp({ config: loadConfig({}) });
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", devMode: false });
    await app.close();
  });

  it("reports dev mode only when explicitly enabled", async () => {
    const app = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }) });
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.json()).toMatchObject({ devMode: true });
    await app.close();
  });
});
