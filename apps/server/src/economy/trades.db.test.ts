import type { ResourceId } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { acceptTrade, closeTrade, getTrade, offerTrade, TradeError } from "./trades";
import { auditWallet, changeWallet, getBalances, getLedger } from "./wallet";

describe.skipIf(!hasTestDatabase)("trades (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  const player = async (name: string, start: Partial<Record<ResourceId, number>> = {}) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id ?? "";
    if (Object.keys(start).length) await changeWallet(db.pool, id, start, { reason: "dev_grant" });
    return id;
  };

  /** Sum of every resource over the given players: a trade must never change it. */
  const totals = async (...players: string[]) => {
    const sum: Record<string, number> = {};
    for (const p of players) {
      for (const [resource, amount] of Object.entries(await getBalances(db.pool, p)))
        sum[resource] = (sum[resource] ?? 0) + amount;
    }
    return sum;
  };

  const expectTradeError = async (promise: Promise<unknown>, code: TradeError["code"]) => {
    await expect(promise).rejects.toBeInstanceOf(TradeError);
    await expect(promise).rejects.toMatchObject({ code });
  };

  it("an offer moves nothing; accepting moves both sides and creates nothing", async () => {
    const alice = await player("Аліса", { gold: 1000 });
    const bob = await player("Богдан", { wood: 30 });
    const before = await totals(alice, bob);

    const trade = await offerTrade(db.pool, alice, { to: bob, give: { gold: 500 }, want: { wood: 10 } });
    expect(trade.status).toBe("pending");
    expect(await getBalances(db.pool, alice)).toMatchObject({ gold: 1000, wood: 0 });

    const accepted = await acceptTrade(db.pool, bob, trade.id);
    expect(accepted.status).toBe("accepted");
    expect(await getBalances(db.pool, alice)).toMatchObject({ gold: 500, wood: 10 });
    expect(await getBalances(db.pool, bob)).toMatchObject({ gold: 500, wood: 20 });
    expect(await totals(alice, bob)).toEqual(before);
    expect((await getLedger(db.pool, bob))[0]).toMatchObject({ reason: "trade", ref: `trade:${trade.id}` });
    expect(await auditWallet(db.pool, alice)).toEqual([]);
    expect(await auditWallet(db.pool, bob)).toEqual([]);
  });

  it("an interrupted trade neither creates nor loses resources", async () => {
    const alice = await player("Аліса 2", { gold: 1000 });
    const bob = await player("Богдан 2", { wood: 30 });
    const before = { alice: await getBalances(db.pool, alice), bob: await getBalances(db.pool, bob) };
    const ledgers = { alice: await getLedger(db.pool, alice), bob: await getLedger(db.pool, bob) };
    const trade = await offerTrade(db.pool, alice, { to: bob, give: { gold: 500 }, want: { wood: 10 } });

    // 1. The code fails halfway: one wallet already changed inside the transaction.
    await expect(
      acceptTrade(db.pool, bob, trade.id, Date.now(), {
        afterFirstLeg: async () => {
          throw new Error("server crashed between the two legs");
        },
      }),
    ).rejects.toThrow("crashed");

    // 2. The database connection dies halfway.
    await expect(
      acceptTrade(db.pool, bob, trade.id, Date.now(), {
        afterFirstLeg: async (client) => {
          const { rows } = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
          await db.pool.query("SELECT pg_terminate_backend($1)", [rows[0]?.pid]);
        },
      }),
    ).rejects.toThrow();

    expect(await getBalances(db.pool, alice)).toEqual(before.alice);
    expect(await getBalances(db.pool, bob)).toEqual(before.bob);
    expect(await getLedger(db.pool, alice)).toEqual(ledgers.alice);
    expect(await getLedger(db.pool, bob)).toEqual(ledgers.bob);
    expect((await getTrade(db.pool, trade.id)).status).toBe("pending");

    // And after all that it still works once.
    await acceptTrade(db.pool, bob, trade.id);
    expect(await getBalances(db.pool, alice)).toMatchObject({ gold: 500, wood: 10 });
  });

  it("refuses when either side cannot pay, changing nothing", async () => {
    const alice = await player("Аліса 3", { gold: 1000 });
    const bob = await player("Богдан 3", { wood: 5 });
    const trade = await offerTrade(db.pool, alice, { to: bob, give: { gold: 500 }, want: { wood: 10 } });
    await expectTradeError(acceptTrade(db.pool, bob, trade.id), "insufficient_resources");
    await expect(acceptTrade(db.pool, bob, trade.id)).rejects.toMatchObject({
      details: { player: "accepter", missing: { wood: 5 } },
    });

    // The offerer spent the gold after offering.
    await changeWallet(db.pool, bob, { wood: 5 }, { reason: "dev_grant" });
    await changeWallet(db.pool, alice, { gold: -900 }, { reason: "building" });
    await expect(acceptTrade(db.pool, bob, trade.id)).rejects.toMatchObject({
      code: "insufficient_resources",
      details: { player: "offerer", missing: { gold: 400 } },
    });
    expect(await getBalances(db.pool, alice)).toMatchObject({ gold: 100, wood: 0 });
    expect(await getBalances(db.pool, bob)).toMatchObject({ gold: 0, wood: 10 });
    expect((await getTrade(db.pool, trade.id)).status).toBe("pending");
  });

  it("applies a trade once even when accepted twice at the same time", async () => {
    const alice = await player("Аліса 4", { gold: 1000 });
    const bob = await player("Богдан 4", { wood: 30 });
    const trade = await offerTrade(db.pool, alice, { to: bob, give: { gold: 100 }, want: { wood: 1 } });
    const results = await Promise.allSettled([1, 2, 3].map(() => acceptTrade(db.pool, bob, trade.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await getBalances(db.pool, bob)).toMatchObject({ gold: 100, wood: 29 });
  });

  it("does not deadlock on opposite trades accepted together", async () => {
    const alice = await player("Аліса 5", { gold: 1000, ore: 50 });
    const bob = await player("Богдан 5", { gold: 1000, ore: 50 });
    const before = await totals(alice, bob);
    const one = await offerTrade(db.pool, alice, { to: bob, give: { gold: 10 }, want: { ore: 1 } });
    const two = await offerTrade(db.pool, bob, { to: alice, give: { gold: 20 }, want: { ore: 2 } });
    await Promise.all([acceptTrade(db.pool, bob, one.id), acceptTrade(db.pool, alice, two.id)]);
    expect(await totals(alice, bob)).toEqual(before);
    expect(await getBalances(db.pool, alice)).toMatchObject({ gold: 1010, ore: 49 });
  });

  it("lets only the right player accept, decline or cancel", async () => {
    const alice = await player("Аліса 6", { gold: 100 });
    const bob = await player("Богдан 6");
    const carol = await player("Кирило 6");
    const trade = await offerTrade(db.pool, alice, { to: bob, give: { gold: 10 }, want: {} });
    await expectTradeError(acceptTrade(db.pool, alice, trade.id), "not_yours");
    await expectTradeError(acceptTrade(db.pool, carol, trade.id), "not_yours");
    await expectTradeError(closeTrade(db.pool, alice, trade.id, "decline"), "not_yours");
    await expectTradeError(closeTrade(db.pool, bob, trade.id, "cancel"), "not_yours");
    expect((await closeTrade(db.pool, alice, trade.id, "cancel")).status).toBe("cancelled");
    await expectTradeError(acceptTrade(db.pool, bob, trade.id), "not_pending");
  });

  it("refuses expired offers and trading with yourself", async () => {
    const alice = await player("Аліса 7", { gold: 100 });
    const bob = await player("Богдан 7");
    const trade = await offerTrade(db.pool, alice, { to: bob, give: { gold: 10 }, want: {} });
    await expectTradeError(acceptTrade(db.pool, bob, trade.id, Date.now() + 25 * 3_600_000), "expired");
    await expectTradeError(offerTrade(db.pool, alice, { to: alice, give: { gold: 1 }, want: {} }), "unknown_player");
  });
});

describe.skipIf(!hasTestDatabase)("trade API guards", () => {
  let db: TestDatabase;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it("needs a login, validates offers and hides the dev trader", async () => {
    expect((await app.inject({ method: "GET", url: "/trades" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/dev/trader" })).statusCode).toBe(404);
    const registered = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { email: "merchant@test.dev", password: "correct horse battery", name: "Купець" },
    });
    const setCookie = registered.headers["set-cookie"];
    const cookie = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const bad = await app.inject({
      method: "POST",
      url: "/trades",
      headers: { cookie },
      payload: { to: "00000000-0000-4000-8000-000000000009", give: { gold: -1 }, want: {} },
    });
    expect(bad.statusCode).toBe(400);
    const nobody = await app.inject({
      method: "POST",
      url: "/trades",
      headers: { cookie },
      payload: { to: "00000000-0000-4000-8000-000000000009", give: { gold: 1 }, want: {} },
    });
    expect(nobody.statusCode).toBe(404);
  });
});
