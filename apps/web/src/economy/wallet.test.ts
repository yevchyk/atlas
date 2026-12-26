import { type Balances, resourceIds } from "@atlas/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import resourcesJson from "../../../../content/resources.json";
import { refreshWallet, resources } from "./wallet";

const fetchMock = vi.fn<typeof fetch>();

const balances = (over: Partial<Balances> = {}): Balances => ({
  gold: 120,
  wood: 30,
  ore: 15,
  mercury: 2,
  sulfur: 0,
  crystal: 1,
  gems: 4,
  ...over,
});

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("wallet resources", () => {
  it("lists every resource the game knows, once, in the order of content/resources.json", () => {
    expect(resources.map((r) => r.id)).toEqual(resourcesJson.map((r) => r.id));
    expect([...resources.map((r) => r.id)].sort()).toEqual([...resourceIds].sort());
  });

  it("gives each resource a name and a tier, base ones before rare ones", () => {
    for (const r of resources) {
      expect(r.name.trim()).not.toBe("");
      expect(["base", "rare"]).toContain(r.tier);
    }
    const tiers = resources.map((r) => r.tier);
    expect(tiers.lastIndexOf("base")).toBeLessThan(tiers.indexOf("rare"));
  });
});

describe("refreshWallet", () => {
  it("reads GET /wallet through the proxy with the session cookie and returns the balances", async () => {
    fetchMock.mockResolvedValue(Response.json({ balances: balances() }));
    await expect(refreshWallet()).resolves.toEqual(balances());
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/wallet",
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("asks the server again on every call instead of reusing what it read before", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ balances: balances() }));
    fetchMock.mockResolvedValueOnce(Response.json({ balances: balances({ wood: 0, gold: 200 }) }));
    await refreshWallet();
    await expect(refreshWallet()).resolves.toEqual(balances({ wood: 0, gold: 200 }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns null when logged out (401) instead of throwing", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "unauthorized", message: "Увійди" }, { status: 401 }));
    await expect(refreshWallet()).resolves.toBeNull();
  });

  it("returns null when the server cannot be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(refreshWallet()).resolves.toBeNull();
  });

  it("forgets old balances after a failed refresh, so a logged-out player sees no wallet", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ balances: balances() }));
    await expect(refreshWallet()).resolves.toEqual(balances());
    fetchMock.mockResolvedValueOnce(Response.json({ error: "unauthorized" }, { status: 401 }));
    await expect(refreshWallet()).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(Response.json({ balances: balances({ gems: 9 }) }));
    await expect(refreshWallet()).resolves.toEqual(balances({ gems: 9 }));
  });
});
