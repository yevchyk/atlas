import { describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";

const kyiv = { lat: 50.4501, lng: 30.5234 };

async function post(devMode: boolean, body: unknown) {
  const app = buildApp({ config: loadConfig(devMode ? { ATLAS_DEV_MODE: "true" } : {}) });
  const response = await app.inject({ method: "POST", url: "/location", payload: body as object });
  await app.close();
  return response;
}

describe("POST /location", () => {
  it("accepts a GPS position in production mode", async () => {
    const response = await post(false, { ...kyiv, accuracy: 12, source: "gps" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ accepted: true, source: "gps" });
  });

  it("refuses a simulated position when dev mode is off", async () => {
    const response = await post(false, { ...kyiv, source: "simulator" });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: "simulator_disabled" });
  });

  it("accepts a simulated position in dev mode", async () => {
    const response = await post(true, { ...kyiv, source: "simulator" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ accepted: true, source: "simulator" });
  });

  it("rejects coordinates out of range", async () => {
    const response = await post(true, { lat: 123, lng: 30, source: "gps" });
    expect(response.statusCode).toBe(400);
  });

  it("rejects an unknown source", async () => {
    const response = await post(true, { ...kyiv, source: "teleport" });
    expect(response.statusCode).toBe(400);
  });
});
