import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { withTransaction } from "../db/pool";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import {
  auditWallet,
  changeWallet,
  changeWalletInTransaction,
  getBalances,
  getLedger,
  InsufficientResourcesError,
} from "./wallet";

describe.skipIf(!hasTestDatabase)("wallet and ledger (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let player = "";

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  beforeEach(async () => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Скарбник') RETURNING id");
    player = rows[0]?.id ?? "";
  });

  afterAll(async () => {
    await db?.drop();
  });

  it("starts empty", async () => {
    const balances = await getBalances(db.pool, player);
    expect(Object.values(balances).every((v) => v === 0)).toBe(true);
    expect(Object.keys(balances)).toContain("gold");
  });

  it("credits and records every change in the ledger", async () => {
    await changeWallet(db.pool, player, { gold: 500, wood: 10 }, { reason: "chest", ref: "chest-1" });
    const result = await changeWallet(db.pool, player, { gold: 250 }, { reason: "outpost_collect", ref: "outpost-7" });
    expect(result.balances).toMatchObject({ gold: 750, wood: 10, ore: 0 });

    const ledger = await getLedger(db.pool, player);
    expect(ledger.map((e) => [e.resource, e.delta, e.balanceAfter, e.reason])).toEqual([
      ["gold", 250, 750, "outpost_collect"],
      ["wood", 10, 10, "chest"],
      ["gold", 500, 500, "chest"],
    ]);
    // Changes made together share one operation.
    expect(ledger[1]?.operationId).toBe(ledger[2]?.operationId);
    expect(await auditWallet(db.pool, player)).toEqual([]);
  });

  it("debits", async () => {
    await changeWallet(db.pool, player, { gold: 100, ore: 5 }, { reason: "chest" });
    const result = await changeWallet(
      db.pool,
      player,
      { gold: -60, ore: -5 },
      { reason: "building", ref: "town-hall" },
    );
    expect(result.balances).toMatchObject({ gold: 40, ore: 0 });
    expect(await auditWallet(db.pool, player)).toEqual([]);
  });

  it("refuses to go below zero and applies nothing at all", async () => {
    await changeWallet(db.pool, player, { gold: 100, wood: 3 }, { reason: "chest" });
    const before = await getLedger(db.pool, player);

    const attempt = changeWallet(db.pool, player, { gold: -50, wood: -5, crystal: -1 }, { reason: "building" });
    await expect(attempt).rejects.toBeInstanceOf(InsufficientResourcesError);
    await expect(attempt).rejects.toMatchObject({ missing: { wood: 2, crystal: 1 } });

    expect(await getBalances(db.pool, player)).toMatchObject({ gold: 100, wood: 3, crystal: 0 });
    expect(await getLedger(db.pool, player)).toEqual(before);
    expect(await auditWallet(db.pool, player)).toEqual([]);
  });

  it("has a database-level guard against negative balances too", async () => {
    await changeWallet(db.pool, player, { gold: 1 }, { reason: "chest" });
    await expect(
      db.pool.query("UPDATE wallets SET amount = -1 WHERE player_id = $1 AND resource = 'gold'", [player]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("rolls back with the caller's transaction", async () => {
    await expect(
      withTransaction(db.pool, async (client) => {
        await changeWalletInTransaction(client, player, { gems: 5 }, { reason: "trade" });
        throw new Error("the trade fell through");
      }),
    ).rejects.toThrow("fell through");
    expect((await getBalances(db.pool, player)).gems).toBe(0);
    expect(await getLedger(db.pool, player)).toEqual([]);
  });

  it("pays once per idempotency key", async () => {
    const first = await changeWallet(
      db.pool,
      player,
      { gold: 10 },
      { reason: "outpost_collect", idempotencyKey: "collect-1" },
    );
    const again = await changeWallet(
      db.pool,
      player,
      { gold: 10 },
      { reason: "outpost_collect", idempotencyKey: "collect-1" },
    );
    expect(first.applied).toBe(true);
    expect(again).toMatchObject({ applied: false, operationId: first.operationId });
    expect((await getBalances(db.pool, player)).gold).toBe(10);

    const racing = await Promise.all(
      Array.from({ length: 5 }, () =>
        changeWallet(db.pool, player, { gold: 7 }, { reason: "outpost_collect", idempotencyKey: "collect-2" }),
      ),
    );
    expect(racing.filter((r) => r.applied)).toHaveLength(1);
    expect((await getBalances(db.pool, player)).gold).toBe(17);
  });

  it("never overspends under concurrent debits", async () => {
    await changeWallet(db.pool, player, { ore: 50 }, { reason: "chest" });
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => changeWallet(db.pool, player, { ore: -10 }, { reason: "building" })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(
      results.filter((r) => r.status === "rejected").every((r) => r.reason instanceof InsufficientResourcesError),
    ).toBe(true);
    expect((await getBalances(db.pool, player)).ore).toBe(0);
    expect(await auditWallet(db.pool, player)).toEqual([]);
  });

  it("rejects fractional and unknown changes", async () => {
    await expect(changeWallet(db.pool, player, { gold: 1.5 }, { reason: "chest" })).rejects.toThrow("integer");
    await expect(changeWallet(db.pool, player, { mithril: 1 } as never, { reason: "chest" })).rejects.toThrow(
      "unknown",
    );
  });
});

describe.skipIf(!hasTestDatabase)("wallet API (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let devApp: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
  });

  afterAll(async () => {
    await app?.close();
    await devApp?.close();
    await db?.drop();
  });

  const login = async (target: FastifyInstance) => {
    const response = await target.inject({ method: "POST", url: "/auth/dev-login" });
    const setCookie = response.headers["set-cookie"];
    return ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
  };

  it("needs a login", async () => {
    expect((await app.inject({ method: "GET", url: "/wallet" })).statusCode).toBe(401);
  });

  it("grants, spends and refuses overspending through the dev endpoint", async () => {
    const cookie = await login(devApp);
    const grant = await devApp.inject({
      method: "POST",
      url: "/dev/wallet/grant",
      headers: { cookie },
      payload: { changes: { gold: 300 } },
    });
    expect(grant.statusCode).toBe(200);
    const over = await devApp.inject({
      method: "POST",
      url: "/dev/wallet/grant",
      headers: { cookie },
      payload: { changes: { gold: -500 } },
    });
    expect(over.statusCode).toBe(409);
    expect(over.json()).toMatchObject({ error: "insufficient_resources", missing: { gold: 200 } });

    const wallet = await devApp.inject({ method: "GET", url: "/wallet", headers: { cookie } });
    expect(wallet.json()).toMatchObject({ balances: { gold: 300, wood: 0 } });
    const ledger = await devApp.inject({ method: "GET", url: "/wallet/ledger", headers: { cookie } });
    expect((ledger.json() as { entries: unknown[] }).entries).toHaveLength(1);
  });

  it("hides the grant endpoint outside dev mode", async () => {
    const response = await app.inject({ method: "POST", url: "/dev/wallet/grant", payload: { changes: { gold: 1 } } });
    expect(response.statusCode).toBe(404);
  });
});
