import type { LatLng, WalletChanges } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { savePlayerCell } from "../location/store";
import { seedIds } from "../seeds/types";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { MAX_PENDING_OFFERS } from "./trades";
import { changeWallet, getBalances, getLedger } from "./wallet";

/**
 * The wallet and trade routes over HTTP: what the client sees when it is not logged in, sends bad
 * input, or the game says no, and what /trades and /wallet tell about other players. The rules
 * behind them are tested in wallet.db.test.ts, trades.db.test.ts and trade-offers.db.test.ts;
 * here only the layer the client talks to.
 */
type Method = "GET" | "POST";

const UNKNOWN_ID = "00000000-0000-4000-8000-0000000000ff";

describe.skipIf(!hasTestDatabase)("economy routes over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let devApp: FastifyInstance;
  let lng = 30.0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
    await Promise.all([app.ready(), devApp.ready()]);
  });

  afterAll(async () => {
    await app?.close();
    await devApp?.close();
    await db?.drop();
  });

  /** A logged-in player standing in a cell of their own, with `wallet` already in it. */
  const newPlayer = async (name: string, wallet: WalletChanges = {}) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id as string;
    lng += 0.05;
    const at: LatLng = { lat: 50.45, lng };
    const cell = await savePlayerCell(db.pool, id, at, "gps");
    if (Object.keys(wallet).length > 0) await changeWallet(db.pool, id, wallet, { reason: "dev_grant" });
    const token = await createSession(db.pool, id);
    const call = (method: Method, url: string, payload?: object, on = app): Promise<LightMyRequestResponse> =>
      on.inject({ method, url, payload, cookies: { [SESSION_COOKIE]: token } });
    const offer = (to: string, give: WalletChanges, want: WalletChanges = {}) =>
      call("POST", "/trades", { to, give, want });
    return { id, at, cell, call, offer };
  };

  /** Everything the economy routes could change: trades, wallets, the ledger and the players. */
  const economyState = async () => {
    const { rows } = await db.pool.query(
      `SELECT
         (SELECT coalesce(json_agg(json_build_object('id', id, 'status', status, 'expires', expires_at) ORDER BY id), '[]')
            FROM trades) AS trades,
         (SELECT coalesce(json_agg(json_build_object('p', player_id, 'r', resource, 'a', amount) ORDER BY player_id, resource), '[]')
            FROM wallets) AS wallets,
         (SELECT count(*)::int FROM wallet_ledger) AS ledger,
         (SELECT count(*)::int FROM wallet_operations) AS operations,
         (SELECT count(*)::int FROM players) AS players`,
    );
    return rows[0];
  };

  const tradeStatus = async (id: string) =>
    (await db.pool.query<{ status: string }>("SELECT status FROM trades WHERE id = $1", [id])).rows[0]?.status;

  const expectRefusal = (response: LightMyRequestResponse, status: number, error: string) => {
    expect({ status: response.statusCode, error: response.json().error }).toEqual({ status, error });
    expect(response.json().message).toEqual(expect.any(String));
  };

  it("every player route needs a login; no cookie or a garbage one changes nothing", async () => {
    const alice = await newPlayer("Аліса", { gold: 100 });
    const bob = await newPlayer("Богдан", { wood: 10 });
    const pending = await alice.offer(bob.id, { gold: 10 }, { wood: 1 });
    expect(pending.statusCode).toBe(201);
    const id = pending.json().trade.id as string;
    const before = await economyState();

    const routes: Array<[Method, string, object | undefined]> = [
      ["GET", "/wallet", undefined],
      ["GET", "/wallet/ledger", undefined],
      ["GET", "/wallet/ledger?limit=5", undefined],
      ["GET", "/trades", undefined],
      ["POST", "/trades", { to: bob.id, give: { gold: 1 }, want: {} }],
      ["POST", `/trades/${id}/accept`, undefined],
      ["POST", `/trades/${id}/decline`, undefined],
      ["POST", `/trades/${id}/cancel`, undefined],
    ];
    for (const [method, url, payload] of routes) {
      for (const cookies of [undefined, { [SESSION_COOKIE]: "not-a-session" }]) {
        for (const on of [app, devApp]) {
          const response = await on.inject({ method, url, payload, cookies });
          expect({ method, url, status: response.statusCode }).toEqual({ method, url, status: 401 });
          expect(response.json()).toMatchObject({ error: "unauthorized" });
        }
      }
    }
    // The dev grant asks for a login too, in dev mode.
    const anonymousGrant = await devApp.inject({
      method: "POST",
      url: "/dev/wallet/grant",
      payload: { changes: { gold: 1000 } },
      cookies: { [SESSION_COOKIE]: "not-a-session" },
    });
    expectRefusal(anonymousGrant, 401, "unauthorized");

    expect(await economyState()).toEqual(before);
  });

  it("dev routes are a 404 outside dev mode, even for a logged-in player, and change nothing", async () => {
    const player = await newPlayer("Хитрун", { gold: 50 });
    const before = await economyState();

    expectRefusal(await player.call("POST", "/dev/wallet/grant", { changes: { gold: 1_000_000 } }), 404, "not_found");
    expectRefusal(await player.call("POST", "/dev/trader"), 404, "not_found");
    const traderRows = await db.pool.query("SELECT 1 FROM players WHERE id = $1", [seedIds.trader]);
    expect(traderRows.rowCount).toBe(0);
    expect(await economyState()).toEqual(before);

    // Even with the trader there and an offer waiting for it, production cannot make it accept.
    expect((await player.call("POST", "/dev/trader", undefined, devApp)).statusCode).toBe(200);
    const offered = await player.offer(seedIds.trader, {}, { gold: 1000 });
    expect(offered.statusCode).toBe(201);
    const id = offered.json().trade.id as string;
    const withOffer = await economyState();
    expectRefusal(await player.call("POST", `/dev/trades/${id}/accept-as-trader`), 404, "not_found");
    expect(await tradeStatus(id)).toBe("pending");
    expect(await economyState()).toEqual(withOffer);
    expect(await getBalances(db.pool, player.id)).toMatchObject({ gold: 50 });
    expect((await player.call("POST", `/trades/${id}/cancel`)).statusCode).toBe(200);
  });

  it("bad grant input is a 400 and changes nothing", async () => {
    const player = await newPlayer("Неуважний", { gold: 10 });
    const before = await economyState();
    const cases: Array<object | undefined> = [
      undefined,
      {},
      { changes: {} },
      { changes: { gold: 0 } },
      { changes: { mithril: 5 } },
      { changes: { gold: 5, mithril: 5 } },
      { changes: { gold: 1.5 } },
      { changes: { gold: "5" } },
      { changes: { gold: null } },
      { changes: { gold: Number.MAX_SAFE_INTEGER + 1 } },
      { changes: [5] },
      { changes: "gold" },
      { changes: { gold: 5 }, idempotencyKey: "" },
      { changes: { gold: 5 }, idempotencyKey: "k".repeat(101) },
      { changes: { gold: 5 }, idempotencyKey: 42 },
    ];
    for (const payload of cases) {
      const response = await player.call("POST", "/dev/wallet/grant", payload, devApp);
      expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
      expect(response.json()).toMatchObject({ error: "invalid_input", message: expect.any(String) });
    }
    expect(await economyState()).toEqual(before);
  });

  it("a grant is applied once per idempotency key, and overspending is a 409 with what is missing", async () => {
    const player = await newPlayer("Скарбник");
    const key = "k".repeat(100);
    const first = await player.call(
      "POST",
      "/dev/wallet/grant",
      { changes: { gold: 100 }, idempotencyKey: key },
      devApp,
    );
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ applied: true, balances: { gold: 100 } });
    const again = await player.call(
      "POST",
      "/dev/wallet/grant",
      { changes: { gold: 100 }, idempotencyKey: key },
      devApp,
    );
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({
      applied: false,
      operationId: first.json().operationId,
      balances: { gold: 100 },
    });
    expect(await getLedger(db.pool, player.id)).toHaveLength(1);

    const before = await economyState();
    const over = await player.call("POST", "/dev/wallet/grant", { changes: { gold: -150, wood: -1, ore: 3 } }, devApp);
    expectRefusal(over, 409, "insufficient_resources");
    expect(over.json().missing).toEqual({ gold: 50, wood: 1 });
    expect(await economyState()).toEqual(before);
    expect((await player.call("GET", "/wallet")).json().balances).toMatchObject({ gold: 100, wood: 0, ore: 0 });
  });

  it("the ledger is newest first, honours a valid limit and defaults to 50", async () => {
    const player = await newPlayer("Бухгалтер");
    for (let i = 1; i <= 55; i++) await changeWallet(db.pool, player.id, { gold: i }, { reason: "dev_grant" });

    const byDefault = await player.call("GET", "/wallet/ledger");
    expect(byDefault.statusCode).toBe(200);
    const entries = byDefault.json().entries as Array<{ id: number; delta: number }>;
    expect(entries).toHaveLength(50);
    expect(entries[0]?.delta).toBe(55);
    expect(entries[49]?.delta).toBe(6);
    expect(entries.map((entry) => entry.id)).toEqual([...entries.map((entry) => entry.id)].sort((a, b) => b - a));

    for (const [limit, count, newest] of [
      [1, 1, 55],
      [3, 3, 55],
      [500, 55, 55],
    ] as const) {
      const response = await player.call("GET", `/wallet/ledger?limit=${limit}`);
      expect(response.statusCode).toBe(200);
      expect(response.json().entries).toHaveLength(count);
      expect(response.json().entries[0].delta).toBe(newest);
    }
  });

  // Found by this test: GET /wallet/ledger validates `limit` with `.parse(request.query)`, which
  // throws a ZodError that the app has no handler for, so limit=0, 501, -1, 1.5 or "abc" is a
  // 500 Internal Server Error instead of a 400 (Fastify's default body, with the raw Zod issues as
  // `message`). Nothing changes, but the client gets the wrong code. Fix: `safeParse` and reply 400 invalid_input, as the
  // other routes do. When it is fixed, this test starts to "fail": change `it.fails` to `it`.
  it.fails("a bad ledger limit is a 400 invalid_input, not a 500", async () => {
    const player = await newPlayer("Цікавий", { gold: 5 });
    for (const limit of ["0", "501", "-1", "1.5", "abc"]) {
      const response = await player.call("GET", `/wallet/ledger?limit=${limit}`);
      expect({ limit, status: response.statusCode }).toEqual({ limit, status: 400 });
      expect(response.json()).toMatchObject({ error: "invalid_input" });
    }
  });

  it("bad trade offers are a 400 and create nothing", async () => {
    const alice = await newPlayer("Аліса 2", { gold: 100 });
    const bob = await newPlayer("Богдан 2", { wood: 10 });
    const before = await economyState();
    const cases: Array<object | undefined> = [
      undefined,
      {},
      { give: { gold: 1 }, want: {} },
      { to: "bob", give: { gold: 1 }, want: {} },
      { to: 42, give: { gold: 1 }, want: {} },
      { to: bob.id, give: {}, want: {} },
      { to: bob.id, want: { wood: 1 } },
      { to: bob.id, give: { gold: 1 } },
      { to: bob.id, give: { gold: 0 }, want: {} },
      { to: bob.id, give: { gold: -5 }, want: {} },
      { to: bob.id, give: { gold: 1.5 }, want: {} },
      { to: bob.id, give: { gold: "5" }, want: {} },
      { to: bob.id, give: { gold: 1_000_000_001 }, want: {} },
      { to: bob.id, give: { mithril: 1 }, want: {} },
      { to: bob.id, give: {}, want: { mithril: 1 } },
      { to: bob.id, give: { gold: 5 }, want: { gold: 1 } },
      { to: bob.id, give: [1], want: {} },
    ];
    for (const payload of cases) {
      const response = await alice.call("POST", "/trades", payload);
      expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
      expect(response.json()).toMatchObject({ error: "invalid_input", message: expect.any(String) });
    }
    expect(await economyState()).toEqual(before);
  });

  it("an offer is a 201 for both sides; accepting moves resources both ways and returns the new balances", async () => {
    const alice = await newPlayer("Аліса 3", { gold: 100 });
    const bob = await newPlayer("Богдан 3", { wood: 10 });
    const offered = await alice.offer(bob.id, { gold: 30 }, { wood: 4 });
    expect(offered.statusCode).toBe(201);
    const trade = offered.json().trade;
    expect(trade).toMatchObject({
      from: { id: alice.id, name: "Аліса 3" },
      to: { id: bob.id, name: "Богдан 3" },
      give: { gold: 30 },
      want: { wood: 4 },
      status: "pending",
      resolvedAt: null,
    });
    // Offering moves nothing.
    expect(await getBalances(db.pool, alice.id)).toMatchObject({ gold: 100, wood: 0 });

    const outgoing = (await alice.call("GET", "/trades")).json().trades;
    const incoming = (await bob.call("GET", "/trades")).json().trades;
    expect(outgoing).toEqual([trade]);
    expect(incoming).toEqual([trade]);

    const accepted = await bob.call("POST", `/trades/${trade.id}/accept`);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().trade).toMatchObject({ id: trade.id, status: "accepted", resolvedAt: expect.any(String) });
    expect(accepted.json().balances).toMatchObject({ gold: 30, wood: 6 });
    expect((await alice.call("GET", "/wallet")).json().balances).toMatchObject({ gold: 70, wood: 4 });
    const ledger = (await alice.call("GET", "/wallet/ledger?limit=2")).json().entries;
    expect(ledger).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "trade", resource: "gold", delta: -30, ref: `trade:${trade.id}` }),
        expect.objectContaining({ reason: "trade", resource: "wood", delta: 4, ref: `trade:${trade.id}` }),
      ]),
    );
    expect((await bob.call("GET", "/trades")).json().trades[0]).toMatchObject({ status: "accepted" });
  });

  it("decline and cancel close a trade without moving anything; a closed trade is a 409", async () => {
    const alice = await newPlayer("Аліса 4", { gold: 100 });
    const bob = await newPlayer("Богдан 4", { wood: 10 });
    const before = await Promise.all([getBalances(db.pool, alice.id), getBalances(db.pool, bob.id)]);

    const first = (await alice.offer(bob.id, { gold: 10 }, { wood: 1 })).json().trade.id as string;
    const declined = await bob.call("POST", `/trades/${first}/decline`);
    expect(declined.statusCode).toBe(200);
    expect(declined.json()).toMatchObject({ trade: { status: "declined" }, balances: before[1] });

    const second = (await alice.offer(bob.id, { gold: 10 }, { wood: 1 })).json().trade.id as string;
    const cancelled = await alice.call("POST", `/trades/${second}/cancel`);
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toMatchObject({ trade: { status: "cancelled" }, balances: before[0] });

    const closed = await economyState();
    for (const id of [first, second]) {
      expectRefusal(await bob.call("POST", `/trades/${id}/accept`), 409, "not_pending");
      expectRefusal(await bob.call("POST", `/trades/${id}/decline`), 409, "not_pending");
      expectRefusal(await alice.call("POST", `/trades/${id}/cancel`), 409, "not_pending");
    }
    expect(await economyState()).toEqual(closed);
    expect([await getBalances(db.pool, alice.id), await getBalances(db.pool, bob.id)]).toEqual(before);
  });

  it("each refusal maps to its status code and changes nothing", async () => {
    const alice = await newPlayer("Аліса 5", { gold: 100 });
    const bob = await newPlayer("Богдан 5", { wood: 2 });
    const id = (await alice.offer(bob.id, { gold: 10 }, { wood: 1 })).json().trade.id as string;
    const before = await economyState();

    // not_found: a malformed or unknown id, on every action.
    for (const action of ["accept", "decline", "cancel"]) {
      for (const bad of ["nope", "123", UNKNOWN_ID]) {
        expectRefusal(await bob.call("POST", `/trades/${bad}/${action}`), 404, "not_found");
      }
    }
    // not_yours: the offerer cannot accept or decline; the other side cannot cancel.
    expectRefusal(await alice.call("POST", `/trades/${id}/accept`), 403, "not_yours");
    expectRefusal(await alice.call("POST", `/trades/${id}/decline`), 403, "not_yours");
    expectRefusal(await bob.call("POST", `/trades/${id}/cancel`), 403, "not_yours");
    // unknown_player: nobody, or yourself.
    expectRefusal(await alice.offer(UNKNOWN_ID, { gold: 1 }), 404, "unknown_player");
    expectRefusal(await alice.offer(alice.id, { gold: 1 }), 404, "unknown_player");
    expect(await economyState()).toEqual(before);

    // insufficient_resources: the accepter cannot pay, then the offerer cannot.
    const greedy = (await alice.offer(bob.id, {}, { wood: 5 })).json().trade.id as string;
    const generous = (await alice.offer(bob.id, { gold: 500 })).json().trade.id as string;
    const withOffers = await economyState();
    const bobShort = await bob.call("POST", `/trades/${greedy}/accept`);
    expectRefusal(bobShort, 409, "insufficient_resources");
    expect(bobShort.json()).toMatchObject({ player: "accepter", missing: { wood: 3 } });
    const aliceShort = await bob.call("POST", `/trades/${generous}/accept`);
    expectRefusal(aliceShort, 409, "insufficient_resources");
    expect(aliceShort.json()).toMatchObject({ player: "offerer", missing: { gold: 400 } });
    expect(await economyState()).toEqual(withOffers);

    // expired: the deadline passed (trades read the wall clock, not the dev clock, so move the deadline).
    await db.pool.query("UPDATE trades SET expires_at = now() - interval '1 minute' WHERE id = $1", [id]);
    const expired = await economyState();
    expectRefusal(await bob.call("POST", `/trades/${id}/accept`), 409, "expired");
    expect((await bob.call("GET", "/trades")).json().trades.find((t: { id: string }) => t.id === id)).toMatchObject({
      status: "expired",
    });
    expect(await economyState()).toEqual(expired);
    expect(await getBalances(db.pool, alice.id)).toMatchObject({ gold: 100, wood: 0 });
    expect(await getBalances(db.pool, bob.id)).toMatchObject({ gold: 0, wood: 2 });
  });

  it("more open offers than allowed is a 429 and creates nothing", async () => {
    const alice = await newPlayer("Аліса 6", { gold: 100 });
    const bob = await newPlayer("Богдан 6");
    for (let i = 0; i < MAX_PENDING_OFFERS; i++) expect((await alice.offer(bob.id, { gold: 1 })).statusCode).toBe(201);
    const before = await economyState();
    expectRefusal(await alice.offer(bob.id, { gold: 1 }), 429, "too_many_offers");
    expect(await economyState()).toEqual(before);
    expect((await alice.call("GET", "/trades")).json().trades).toHaveLength(MAX_PENDING_OFFERS);
  });

  it("in dev mode the trader is created once and accepts offers made to it", async () => {
    const player = await newPlayer("Мандрівник", { gold: 100 });
    const first = await player.call("POST", "/dev/trader", undefined, devApp);
    expect(first.statusCode).toBe(200);
    expect(first.json().trader).toEqual({ id: seedIds.trader, name: "Мандрівний торговець" });
    // Created by the earlier test already: asking again neither duplicates it nor grants again.
    const again = await player.call("POST", "/dev/trader", undefined, devApp);
    expect(again.json().balances).toEqual(first.json().balances);
    const traderBefore = first.json().balances as Record<string, number>;

    const id = (await player.offer(seedIds.trader, { gold: 40 }, { ore: 5 })).json().trade.id as string;
    const accepted = await player.call("POST", `/dev/trades/${id}/accept-as-trader`, undefined, devApp);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().trade).toMatchObject({ id, status: "accepted", to: { id: seedIds.trader } });
    expect(await getBalances(db.pool, player.id)).toMatchObject({ gold: 60, ore: 5 });
    expect(await getBalances(db.pool, seedIds.trader)).toMatchObject({
      gold: (traderBefore.gold ?? 0) + 40,
      ore: (traderBefore.ore ?? 0) - 5,
    });

    // The trader can only accept what was offered to it.
    const other = await newPlayer("Інший");
    const notForTrader = (await player.offer(other.id, { gold: 1 })).json().trade.id as string;
    const before = await economyState();
    for (const [url, status, error] of [
      [`/dev/trades/${notForTrader}/accept-as-trader`, 403, "not_yours"],
      [`/dev/trades/${id}/accept-as-trader`, 409, "not_pending"],
      ["/dev/trades/nope/accept-as-trader", 404, "not_found"],
      [`/dev/trades/${UNKNOWN_ID}/accept-as-trader`, 404, "not_found"],
    ] as const) {
      expectRefusal(await player.call("POST", url, undefined, devApp), status, error);
    }
    expect(await economyState()).toEqual(before);
  });

  it("wallet and trade responses carry no cells or coordinates, and nobody sees other players' trades", async () => {
    const alice = await newPlayer("Аліса 7", { gold: 100 });
    const bob = await newPlayer("Богдан 7", { wood: 10 });
    const carol = await newPlayer("Кирило 7", { gems: 3 });
    const id = (await alice.offer(bob.id, { gold: 5 }, { wood: 1 })).json().trade.id as string;
    await alice.offer(bob.id, { gold: 1 });

    const responses = [
      await alice.call("GET", "/wallet"),
      await alice.call("GET", "/wallet/ledger"),
      await alice.call("GET", "/trades"),
      await bob.call("GET", "/trades"),
      await bob.call("POST", `/trades/${id}/accept`),
    ];
    const forbiddenKeys = /"(cell|lat|lng|lon|latitude|longitude|position|location|coords?)"\s*:/i;
    for (const response of responses) {
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toMatch(forbiddenKeys);
      for (const player of [alice, bob, carol]) {
        expect(response.body).not.toContain(player.cell);
      }
    }

    // Carol sees none of Alice and Bob's trades and cannot touch them.
    expect((await carol.call("GET", "/trades")).json()).toEqual({ trades: [] });
    const before = await economyState();
    for (const action of ["accept", "decline", "cancel"]) {
      expectRefusal(await carol.call("POST", `/trades/${id}/${action}`), 403, "not_yours");
    }
    expect(await economyState()).toEqual(before);
  });
});
