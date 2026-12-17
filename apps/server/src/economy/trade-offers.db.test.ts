import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { runTogether } from "../test/run-together";
import {
  acceptTrade,
  closeTrade,
  getTrade,
  listTrades,
  MAX_PENDING_OFFERS,
  offerTrade,
  TRADE_TTL_HOURS,
} from "./trades";
import { auditWallet, changeWallet, getBalances } from "./wallet";

describe.skipIf(!hasTestDatabase)("open trade offers (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  const player = async (name: string, gold = 0) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id ?? "";
    if (gold > 0) await changeWallet(db.pool, id, { gold }, { reason: "dev_grant" });
    return id;
  };
  const offer = (from: string, to: string, now?: number) =>
    offerTrade(db.pool, from, { to, give: { gold: 10 }, want: {} }, now);

  it("limits open offers; closed and expired ones free a place", async () => {
    const alice = await player("Аліса", 100);
    const bob = await player("Богдан");
    const now = Date.now();
    const trades = [];
    for (let i = 0; i < MAX_PENDING_OFFERS; i++) trades.push(await offer(alice, bob, now));
    await expect(offer(alice, bob, now)).rejects.toMatchObject({ code: "too_many_offers" });
    // The limit is for the one who offers, not for the one who gets the offers.
    await offer(bob, alice, now);

    await closeTrade(db.pool, alice, trades[0]?.id ?? "", "cancel", now);
    await offer(alice, bob, now);
    await acceptTrade(db.pool, bob, trades[1]?.id ?? "", now);
    await offer(alice, bob, now);
    await expect(offer(alice, bob, now)).rejects.toMatchObject({ code: "too_many_offers" });

    await offer(alice, bob, now + TRADE_TTL_HOURS * 3_600_000);
  });

  // Known bug: offerTrade counts the open offers and adds a new one without a lock, so offers sent together
  // all see a free place. Fix: do both in one transaction under a lock per player, as battle starts do.
  // When it is fixed, this test starts to "fail": change `it.fails` to `it`.
  it.fails("holds the limit when many offers arrive together", async () => {
    const alice = await player("Аліса 2", 100);
    const bob = await player("Богдан 2");
    for (let i = 1; i < MAX_PENDING_OFFERS; i++) await offer(alice, bob);
    await runTogether(
      db,
      "trades",
      Array.from({ length: 5 }, () => () => offer(alice, bob)),
    );
    expect((await listTrades(db.pool, alice)).filter((trade) => trade.status === "pending")).toHaveLength(
      MAX_PENDING_OFFERS,
    );
  });

  it("either accepts or cancels when both happen at once, never half of each", async () => {
    const alice = await player("Аліса 3", 100);
    const bob = await player("Богдан 3");
    let moved = 0;
    for (let i = 0; i < 8; i++) {
      const trade = await offer(alice, bob);
      const results = await Promise.allSettled([
        acceptTrade(db.pool, bob, trade.id),
        closeTrade(db.pool, alice, trade.id, "cancel"),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "not_pending" } });
      const { status } = await getTrade(db.pool, trade.id);
      expect(status).toBe(results[0]?.status === "fulfilled" ? "accepted" : "cancelled");
      if (status === "accepted") moved += 10;
      expect((await getBalances(db.pool, alice)).gold).toBe(100 - moved);
      expect((await getBalances(db.pool, bob)).gold).toBe(moved);
    }
    expect(await auditWallet(db.pool, alice)).toEqual([]);
    expect(await auditWallet(db.pool, bob)).toEqual([]);
  });
});
