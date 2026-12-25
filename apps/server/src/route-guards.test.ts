import type { FastifyInstance, RouteOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Pool } from "./db/pool";

/** Every route the app registers, collected as it starts, so new routes are covered without editing this file. */
const routes = vi.hoisted(() => [] as Array<{ method: string; url: string }>);

vi.mock("fastify", async (importOriginal) => {
  const original = await importOriginal<typeof import("fastify")>();
  return {
    ...original,
    default: (options: object) => {
      const app = original.default(options);
      app.addHook("onRoute", (route: RouteOptions) => {
        for (const method of [route.method].flat()) {
          if (method !== "HEAD") routes.push({ method, url: route.url });
        }
      });
      return app;
    },
  };
});

const { buildApp } = await import("./app");
const { loadConfig } = await import("./config");

const isDevRoute = (url: string) => url.startsWith("/dev/") || url.includes("/dev-");

/** Fails on any use: a refused request must be turned away before it reaches the database. */
const query = vi.fn(async () => {
  throw new Error("the database must not be touched");
});
const pool = { query, connect: query } as unknown as Pool;

describe("route guards in production", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = buildApp({ config: loadConfig({}), pool });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("sees the dev routes", () => {
    const dev = routes.filter((route) => isDevRoute(route.url)).map((route) => `${route.method} ${route.url}`);
    expect(dev).toEqual(
      expect.arrayContaining(["POST /auth/dev-login", "POST /dev/wallet/grant", "POST /dev/clock", "GET /dev/clock"]),
    );
  });

  it("answers 404 on every dev-only route, before touching the database", async () => {
    const answers: Record<string, number> = {};
    const expected: Record<string, number> = {};
    for (const { method, url } of routes.filter((route) => isDevRoute(route.url))) {
      const response = await app.inject({ method: method as "GET", url: url.replace(/:\w+/g, "1") });
      answers[`${method} ${url}`] = response.statusCode;
      expected[`${method} ${url}`] = 404;
    }
    expect(answers).toEqual(expected);
    expect(query).not.toHaveBeenCalled();
  });

  it("asks a guest to log in on every route that changes a player's game", async () => {
    const open = ["/auth/register", "/auth/guest", "/auth/login", "/auth/logout", "/location"];
    const answers: Record<string, number> = {};
    const expected: Record<string, number> = {};
    for (const { method, url } of routes) {
      if (method === "GET" || isDevRoute(url) || open.includes(url)) continue;
      const response = await app.inject({ method: method as "POST", url: url.replace(/:\w+/g, "1") });
      answers[`${method} ${url}`] = response.statusCode;
      expected[`${method} ${url}`] = 401;
    }
    expect(Object.keys(answers)).toContain("POST /battles");
    expect(answers).toEqual(expected);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("loadConfig", () => {
  it("turns dev mode on only for the exact value true", () => {
    expect(loadConfig({ ATLAS_DEV_MODE: "true" }).devMode).toBe(true);
    for (const value of [undefined, "", "false", "1", "TRUE", "yes"]) {
      expect(loadConfig({ ATLAS_DEV_MODE: value }).devMode, String(value)).toBe(false);
    }
  });
});
