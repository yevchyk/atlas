import { fileURLToPath } from "node:url";
import { type BattleRecord, type BattleState, chooseAction, currentUnit, replayBattle } from "@atlas/battle";
import { cellCenter, cellNeighbors, cellOf } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { getSquad, listCards } from "../cards/service";
import { loadCastleRules } from "../castle/config";
import { setGarrison } from "../castle/garrison";
import { placeCastle } from "../castle/service";
import { loadConfig } from "../config";
import { changeWallet, getBalances } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { currentPeriod, getObjectsAround, type NearbyObject } from "../world/generation";
import { hasOsm2pgsql, importOsm } from "../world/import";

/**
 * The battle routes over HTTP (routes.ts): what the client sees when it sends bad input, when the game
 * says no, and what a battle or a siege preview tells about the other player. The rules behind them are
 * tested in battles.db.test.ts and siege.db.test.ts; here only the layer the client talks to.
 *
 * Sieges need no OSM world, so most of the routes are tested on siege battles; the lair start
 * (POST /battles) needs real lairs and so osm2pgsql, like battles.db.test.ts.
 */
type Method = "GET" | "POST";
type Call = (method: Method, url: string, payload?: object) => Promise<LightMyRequestResponse>;
interface BattleView {
  id: string;
  kind: string;
  targetId: string;
  status: "active" | "finished";
  strategy: string;
  deadline: string | null;
  winner: string | null;
  state?: BattleState;
}

const NOT_A_UUID = ["x", "123", "not-a-uuid", "00000000-0000-0000-0000-00000000000g"];
const UNKNOWN_UUID = "00000000-0000-4000-8000-000000000000";

const countBattles = async (db: TestDatabase) =>
  (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM battles")).rows[0]?.n ?? 0;

/** The deadline is an ISO string for an active battle, null for a finished one. */
const expectViewShape = (battle: BattleView) => {
  expect(battle).toMatchObject({
    id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    kind: expect.any(String),
    targetId: expect.any(String),
    status: expect.stringMatching(/^(active|finished)$/),
    strategy: expect.any(String),
  });
  if (battle.status === "active") {
    expect(battle.deadline).toEqual(new Date(battle.deadline as string).toISOString());
    expect(battle.winner).toBeNull();
  } else {
    expect(battle.deadline).toBeNull();
  }
};

describe.skipIf(!hasTestDatabase)("battle routes over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let lng = 30.0;
  const rules = loadCastleRules();

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  /** A logged-in player with the starter squad, standing at `at` (or nowhere). */
  const newPlayer = async (name: string, { at = null as { lat: number; lng: number } | null, level = 5 } = {}) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, $2) RETURNING id",
      [name, level],
    );
    const id = rows[0]?.id as string;
    await listCards(db.pool, id);
    if (at) await savePlayerCell(db.pool, id, at, "gps");
    const token = await createSession(db.pool, id);
    const call: Call = (method, url, payload) =>
      app.inject({ method, url, payload, cookies: { [SESSION_COOKIE]: token } });
    return { id, call };
  };

  /** A castle owner at a fresh spot (far from every other castle); `cell` is where they stood. */
  const defender = async (name: string) => {
    lng += 0.05;
    const home = { lat: 50.45, lng };
    const owner = await newPlayer(name, { at: home });
    const castle = await placeCastle(db.pool, owner.id, home, "iron-guild", Date.now() - 2 * 86_400_000);
    return { ...owner, castle, home, cell: cellOf(home) };
  };

  /** An attacker standing at the castle's public point, with money for the siege engines. */
  const attacker = async (name: string, castle: { lat: number; lng: number }, { rich = true, level = 5 } = {}) => {
    const player = await newPlayer(name, { at: castle, level });
    if (rich) {
      await changeWallet(db.pool, player.id, { gold: 100_000, wood: 1000, ore: 1000 }, { reason: "dev_grant" });
    }
    return player;
  };

  /** An active siege battle of a fresh attacker on a fresh castle. */
  const activeSiege = async (name: string) => {
    const target = await defender(`Ціль для ${name}`);
    const player = await attacker(name, target.castle);
    const response = await player.call("POST", `/castles/${target.castle.id}/siege`, {});
    expect(response.statusCode).toBe(201);
    const battle = response.json().battle as BattleView & { state: BattleState };
    expect(battle.status).toBe("active");
    return { ...player, battle, target };
  };

  describe("bad input is a 400 or 404, never a server error, and starts no battle", () => {
    it("on POST /battles", async () => {
      const { call } = await newPlayer("Неуважний", { at: { lat: 50.45, lng: 29.0 } });
      const before = await countBattles(db);
      const cases: (object | undefined)[] = [
        undefined,
        {},
        { lairId: "" },
        { lairId: 42 },
        { lairId: "lair", strategy: "berserk" },
        { lairId: "lair", strategy: 1 },
        { lairId: "lair", quick: "yes" },
      ];
      for (const payload of cases) {
        const response = await call("POST", "/battles", payload);
        expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input", message: expect.any(String) });
      }
      // Well-formed but no such lair: the game's not_found, also for odd ids.
      for (const lairId of ["no-such-lair", UNKNOWN_UUID, "'; DROP TABLE battles; --", "ж".repeat(300)]) {
        const response = await call("POST", "/battles", { lairId });
        expect({ lairId, status: response.statusCode }).toEqual({ lairId, status: 404 });
        expect(response.json()).toMatchObject({ error: "not_found", message: expect.any(String) });
      }
      expect(await countBattles(db)).toBe(before);
    });

    it("an id that is not a uuid is a 404 on every route with an id", async () => {
      const { call } = await newPlayer("Цікавий", { at: { lat: 50.45, lng: 29.1 } });
      const before = await countBattles(db);
      for (const id of NOT_A_UUID) {
        const cases: [Method, string, object | undefined][] = [
          ["GET", `/battles/${id}`, undefined],
          ["GET", `/battles/${id}/record`, undefined],
          ["POST", `/battles/${id}/moves`, { action: { type: "skip", unit: "a" } }],
          ["GET", `/castles/${id}/siege`, undefined],
          ["POST", `/castles/${id}/siege`, {}],
        ];
        for (const [method, url, payload] of cases) {
          const response = await call(method, url, payload);
          expect({ method, url, status: response.statusCode }).toEqual({ method, url, status: 404 });
          expect(response.json()).toMatchObject({ error: "not_found" });
        }
      }
      // A uuid of nothing: the game's not_found.
      for (const [method, url] of [
        ["GET", `/battles/${UNKNOWN_UUID}`],
        ["GET", `/battles/${UNKNOWN_UUID}/record`],
        ["POST", `/battles/${UNKNOWN_UUID}/moves`],
        ["POST", `/castles/${UNKNOWN_UUID}/siege`],
      ] as [Method, string][]) {
        const payload =
          method === "POST" ? (url.endsWith("moves") ? { action: { type: "skip", unit: "a" } } : {}) : undefined;
        const response = await call(method, url, payload);
        expect({ method, url, status: response.statusCode }).toEqual({ method, url, status: 404 });
        expect(response.json()).toMatchObject({ error: "not_found", message: expect.any(String) });
      }
      // The preview answers what stands in the way rather than failing.
      const preview = await call("GET", `/castles/${UNKNOWN_UUID}/siege`);
      expect(preview.statusCode).toBe(200);
      expect(preview.json().siege).toMatchObject({ castleId: UNKNOWN_UUID, problems: ["not_found"] });
      expect(await countBattles(db)).toBe(before);
    });

    it("a malformed move or siege body is a 400 and does not touch the battle", async () => {
      const { call, battle, target } = await activeSiege("Плутаний");
      const unit = currentUnit(battle.state as BattleState)?.id as string;
      const moves: (object | undefined)[] = [
        undefined,
        {},
        { action: null },
        { action: "skip" },
        { action: { type: "dance", unit } },
        { action: { type: "skip" } },
        { action: { type: "skip", unit: 7 } },
        { action: { type: "attack", unit } },
        { action: { type: "ability", unit } },
        { action: { unit } },
      ];
      for (const payload of moves) {
        const response = await call("POST", `/battles/${battle.id}/moves`, payload);
        expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input", message: expect.any(String) });
      }
      const after = (await call("GET", `/battles/${battle.id}`)).json().battle as BattleView;
      expect(after.state?.moves).toEqual(battle.state.moves);

      const before = await countBattles(db);
      for (const payload of [{ strategy: "berserk" }, { quick: 1 }]) {
        const response = await call("POST", `/castles/${target.castle.id}/siege`, payload);
        expect({ payload, status: response.statusCode }).toEqual({ payload, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input" });
      }
      expect(await countBattles(db)).toBe(before);
    });
  });

  describe("the game's refusals reach the client with the right status", () => {
    it("on a siege: own castle, level, distance, position, money, a second siege", async () => {
      const target = await defender("Твердиня");
      const besiege = (call: Call) => call("POST", `/castles/${target.castle.id}/siege`, {});
      const expectRefusal = async (call: Call, status: number, error: string) => {
        const response = await besiege(call);
        expect({ error, status: response.statusCode }).toEqual({ error, status });
        expect(response.json()).toMatchObject({ error, message: expect.any(String) });
      };
      const before = await countBattles(db);

      await expectRefusal(target.call, 409, "own_castle");
      const novice = await attacker("Новачок", target.castle, { level: rules.siege.minPlayerLevel - 1 });
      await expectRefusal(novice.call, 403, "level_too_low");
      const far = await attacker("Здалеку", { lat: target.castle.lat + 0.05, lng: target.castle.lng });
      await expectRefusal(far.call, 403, "too_far");
      const lost = await attacker("Без позиції", target.castle);
      await db.pool.query("DELETE FROM player_location WHERE player_id = $1", [lost.id]);
      await expectRefusal(lost.call, 409, "location_required");
      const poor = await attacker("Бідний", target.castle, { rich: false });
      const poorBefore = await getBalances(db.pool, poor.id);
      await expectRefusal(poor.call, 409, "insufficient_resources");
      expect(await getBalances(db.pool, poor.id)).toEqual(poorBefore);
      expect(await countBattles(db)).toBe(before);

      // The preview names the same problems without changing anything.
      expect((await target.call("GET", `/castles/${target.castle.id}/siege`)).json().siege.problems).toContain(
        "own_castle",
      );
      expect((await far.call("GET", `/castles/${target.castle.id}/siege`)).json().siege.problems).toEqual(["too_far"]);

      const first = await attacker("Перший", target.castle);
      expect((await besiege(first.call)).statusCode).toBe(201);
      const second = await attacker("Другий", target.castle);
      await expectRefusal(second.call, 409, "under_siege");
      // One battle at a time without a hero.
      const other = await defender("Сусідня");
      await savePlayerCell(db.pool, first.id, other.castle, "gps");
      const busy = await first.call("POST", `/castles/${other.castle.id}/siege`, {});
      expect(busy.statusCode).toBe(409);
      expect(busy.json()).toMatchObject({ error: "too_many_battles" });
      expect(await countBattles(db)).toBe(before + 1);
    });

    it("another player's battle is a 403 on view, record and moves, and stays as it was", async () => {
      const { battle } = await activeSiege("Власник бою");
      const stranger = await newPlayer("Чужак", { at: { lat: 50.45, lng: 29.2 } });
      const unit = currentUnit(battle.state)?.id as string;
      for (const [method, url, payload] of [
        ["GET", `/battles/${battle.id}`, undefined],
        ["GET", `/battles/${battle.id}/record`, undefined],
        ["POST", `/battles/${battle.id}/moves`, { action: { type: "skip", unit } }],
      ] as [Method, string, object | undefined][]) {
        const response = await stranger.call(method, url, payload);
        expect({ method, url, status: response.statusCode }).toEqual({ method, url, status: 403 });
        const body = response.json();
        expect(body).toMatchObject({ error: "not_yours", message: expect.any(String) });
        expect(Object.keys(body).sort()).toEqual(["error", "message"]);
      }
      const { rows } = await db.pool.query<{ state: BattleState }>("SELECT state FROM battles WHERE id = $1", [
        battle.id,
      ]);
      expect(rows[0]?.state.moves).toEqual(battle.state.moves);
      expect((await stranger.call("GET", "/battles")).json()).toEqual({ battles: [] });
    });

    it("a wrong move is a 400 invalid_move; a move in a finished battle is a 409", async () => {
      const { call, battle } = await activeSiege("Помилковий");
      const unit = currentUnit(battle.state)?.id as string;
      for (const action of [
        { type: "attack", unit, target: "nobody" },
        { type: "skip", unit: "militia-0" },
        { type: "skip", unit: "nobody" },
        { type: "ability", unit, ability: "no-such-ability" },
      ]) {
        const response = await call("POST", `/battles/${battle.id}/moves`, { action });
        expect({ action, status: response.statusCode }).toEqual({ action, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_move", message: expect.any(String) });
      }

      const target = await defender("Швидка ціль");
      const quick = await attacker("Швидкий", target.castle);
      const started = await quick.call("POST", `/castles/${target.castle.id}/siege`, { quick: true });
      expect(started.statusCode).toBe(201);
      const done = started.json().battle as BattleView;
      expectViewShape(done);
      expect(done.status).toBe("finished");
      const late = await quick.call("POST", `/battles/${done.id}/moves`, { action: { type: "skip", unit: "a" } });
      expect(late.statusCode).toBe(409);
      expect(late.json()).toMatchObject({ error: "finished", message: expect.any(String) });
    });
  });

  describe("happy paths", () => {
    it("a siege starts with 201: battle view, no reward, engines paid", async () => {
      const target = await defender("Облога");
      const player = await attacker("Облоговий", target.castle);
      const preview = (await player.call("GET", `/castles/${target.castle.id}/siege`)).json().siege;
      expect(preview).toMatchObject({ castleId: target.castle.id, problems: [], cost: rules.siege.engineCost.base });
      const wallet = await getBalances(db.pool, player.id);

      const response = await player.call("POST", `/castles/${target.castle.id}/siege`, { strategy: "defensive" });
      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(Object.keys(body).sort()).toEqual(["battle", "reward"]);
      expect(body.reward).toBeNull();
      const battle = body.battle as BattleView;
      expectViewShape(battle);
      expect(battle).toMatchObject({
        kind: "siege",
        targetId: target.castle.id,
        status: "active",
        strategy: "defensive",
      });
      expect(currentUnit(battle.state as BattleState)?.side).toBe("a");
      for (const [resource, amount] of Object.entries(preview.cost as Record<string, number>)) {
        expect((await getBalances(db.pool, player.id))[resource as "gold"]).toBe(
          (wallet[resource as "gold"] ?? 0) - amount,
        );
      }
    });

    it("GET /battles lists only my battles, without the state", async () => {
      const { call, id, battle } = await activeSiege("Список");
      const response = await call("GET", "/battles");
      expect(response.statusCode).toBe(200);
      const battles = response.json().battles as BattleView[];
      expect(battles.map((b) => b.id)).toEqual([battle.id]);
      for (const listed of battles) {
        expectViewShape(listed);
        expect(listed).not.toHaveProperty("state");
      }
      const { rows } = await db.pool.query("SELECT 1 FROM battles WHERE player_id = $1", [id]);
      expect(rows).toHaveLength(1);
    });

    it("a valid move advances the battle; the record replays it exactly", async () => {
      const { call, battle } = await activeSiege("Ходить");
      const action = chooseAction(battle.state, "aggressive");
      const response = await call("POST", `/battles/${battle.id}/moves`, { action });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(Object.keys(body).sort()).toEqual(["battle", "reward"]);
      const after = body.battle as BattleView & { state: BattleState };
      expectViewShape(after);
      expect(after.state.moves.length).toBeGreaterThan(battle.state.moves.length);
      expect(after.state.moves[battle.state.moves.length]).toEqual(action);
      if (after.status === "active") {
        expect(currentUnit(after.state)?.side).toBe("a");
        expect(new Date(after.deadline as string).getTime()).toBeGreaterThanOrEqual(
          new Date(battle.deadline as string).getTime(),
        );
      }

      const record = (await call("GET", `/battles/${battle.id}/record`)).json().record as BattleRecord;
      expect(record).toMatchObject({ version: 1, seed: expect.any(Number), moves: after.state.moves });
      expect(record).not.toHaveProperty("units");
      const view = (await call("GET", `/battles/${battle.id}`)).json().battle as BattleView;
      expect(JSON.parse(JSON.stringify(replayBattle(record)))).toEqual(view.state);
    });
  });

  describe("privacy (CLAUDE.md rule 7)", () => {
    it("a siege preview, battle and record show nothing of the defender but their castle's public point and name", async () => {
      const target = await defender("Захисник");
      // A real garrison, so the defender's cards (not militia) are in the battle.
      const [guard] = (await getSquad(db.pool, target.id)).slots;
      await setGarrison(db.pool, target.id, [{ cardId: guard?.cardId as string, row: "front", slot: 1 }]);
      const player = await attacker("Цікавий нападник", target.castle);

      const preview = await player.call("GET", `/castles/${target.castle.id}/siege`);
      const started = await player.call("POST", `/castles/${target.castle.id}/siege`, {});
      expect(started.statusCode).toBe(201);
      const battle = started.json().battle as BattleView & { state: BattleState };
      expect(Object.keys(battle.state.units)).toContain(`d:${guard?.cardId}`);
      const responses = [
        preview,
        started,
        await player.call("GET", `/battles/${battle.id}`),
        await player.call("GET", `/battles/${battle.id}/record`),
        await player.call("GET", "/battles"),
      ];
      // The server keeps only the defender's cell (and the castle's cell), so that and its centre are
      // all there is to leak.
      const cellCentre = cellCenter(target.cell);
      for (const response of responses) {
        const text = response.body;
        expect(text).not.toContain(target.id);
        expect(text).not.toContain(target.cell);
        expect(text).not.toContain(String(cellCentre.lat));
        expect(text).not.toContain(String(cellCentre.lng));
      }
      // The preview says how far the castle's public point is, not where its owner stood.
      expect(Object.keys(preview.json().siege).sort()).toEqual([
        "castleId",
        "cost",
        "defenderLevel",
        "distance",
        "problems",
      ]);
    });
  });
});

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = hasTestDatabase ? await hasOsm2pgsql() : false;
const schaan = { lat: 47.1705, lng: 9.514 };

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "lair battle routes over HTTP (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let app: FastifyInstance;
    let lairs: NearbyObject[] = [];
    let next = 0;

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      app = buildApp({ config: loadConfig({}), pool: db.pool });
      await app.ready();
      lairs = (await getObjectsAround(db.pool, schaan, 2500, currentPeriod())).objects.filter((o) => o.kind === "lair");
    }, 120_000);

    afterAll(async () => {
      await app?.close();
      await db?.drop();
    });

    /** A logged-in player with the starter squad standing at a fresh lair. */
    const setup = async (name: string) => {
      const lair = lairs[next++] as NearbyObject;
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const id = rows[0]?.id as string;
      await listCards(db.pool, id);
      await savePlayerCell(db.pool, id, lair, "gps");
      const token = await createSession(db.pool, id);
      const call: Call = (method, url, payload) =>
        app.inject({ method, url, payload, cookies: { [SESSION_COOKIE]: token } });
      return { id, lair, call };
    };

    it("starts near the lair with 201; refuses from afar, without a position and a second at once", async () => {
      expect(lairs.length).toBeGreaterThan(4);
      const { id, lair, call } = await setup("Мисливець");
      const start = (payload: object = { lairId: lair.id }) => call("POST", "/battles", payload);

      await db.pool.query("DELETE FROM player_location WHERE player_id = $1", [id]);
      const nowhere = await start();
      expect(nowhere.statusCode).toBe(409);
      expect(nowhere.json()).toMatchObject({ error: "location_required", message: expect.any(String) });

      const near = cellCenter(cellNeighbors(cellOf(lair))[0] as string);
      await savePlayerCell(db.pool, id, { lat: near.lat + 0.05, lng: near.lng }, "gps");
      const far = await start();
      expect(far.statusCode).toBe(403);
      expect(far.json()).toMatchObject({ error: "too_far", message: expect.any(String) });
      expect(await countBattles(db)).toBe(0);

      await savePlayerCell(db.pool, id, near, "gps");
      const response = await start({ lairId: lair.id, strategy: "defensive" });
      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(Object.keys(body).sort()).toEqual(["battle", "reward"]);
      const battle = body.battle as BattleView;
      expectViewShape(battle);
      expect(battle).toMatchObject({ kind: "lair", targetId: lair.id, strategy: "defensive" });
      if (battle.status === "active") {
        expect(body.reward).toBeNull();
        const again = await start();
        expect(again.statusCode).toBe(409);
        expect(again.json()).toMatchObject({ error: "too_many_battles" });
      }
      expect(await countBattles(db)).toBe(1);
    });

    it("a quick battle comes back finished with its reward; a cleared lair is a 409", async () => {
      const { lair, call } = await setup("Поспішний");
      const response = await call("POST", "/battles", { lairId: lair.id, quick: true });
      expect(response.statusCode).toBe(201);
      const { battle, reward } = response.json() as { battle: BattleView; reward: unknown };
      expectViewShape(battle);
      expect(battle.status).toBe("finished");
      expect(battle.winner).toBe(battle.state?.result?.winner);
      expect(reward).not.toBeUndefined();
      // The record of a finished battle replays to the same end.
      const record = (await call("GET", `/battles/${battle.id}/record`)).json().record as BattleRecord;
      expect(replayBattle(record).result).toEqual(battle.state?.result);

      if (battle.winner === "a") {
        const again = await call("POST", "/battles", { lairId: lair.id });
        expect(again.statusCode).toBe(409);
        expect(again.json()).toMatchObject({ error: "already_cleared" });
      }
    });
  },
);
