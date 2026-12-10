import { fileURLToPath } from "node:url";
import { chooseAction, currentUnit, replayBattle, toRecord } from "@atlas/battle";
import { cellCenter, cellNeighbors, cellOf, type LatLng } from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { grantCard, listCards, setSquad } from "../cards/service";
import { loadConfig } from "../config";
import { listHeroes, promoteHero } from "../heroes/service";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { currentPeriod, getObjectsAround, type NearbyObject } from "../world/generation";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { getLair } from "../world/lairs";
import { loadBattleConfig } from "./config";
import { registerBattleRewards } from "./rewards";
import { BattleError, getBattle, refreshBattle, setDeadlineScheduler, startLairBattle, submitMove } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();
const schaan = { lat: 47.1705, lng: 9.514 };
const MINUTE = 60_000;

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "battles on the server (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let lairs: NearbyObject[] = [];
    const scheduled: Array<{ battleId: string; deadline: Date }> = [];
    const turn = loadBattleConfig().timing.turnSeconds.lair * 1000;

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      lairs = (await getObjectsAround(db.pool, schaan, 2500, currentPeriod())).objects.filter((o) => o.kind === "lair");
      setDeadlineScheduler((battleId, deadline) => {
        scheduled.push({ battleId, deadline });
      });
    }, 120_000);

    afterAll(async () => {
      setDeadlineScheduler(() => undefined);
      await db?.drop();
    });

    let lairIndex = 0;
    /** A fresh player standing next to a fresh lair, with the starter squad. */
    const setup = async (name: string) => {
      const lair = lairs[lairIndex++] as NearbyObject;
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const player = rows[0]?.id as string;
      await listCards(db.pool, player);
      await savePlayerCell(db.pool, player, lair, "gps");
      return { player, lair };
    };
    const expectError = async (promise: Promise<unknown>, code: BattleError["code"]) => {
      await expect(promise).rejects.toBeInstanceOf(BattleError);
      await expect(promise).rejects.toMatchObject({ code });
    };

    it("starts only near the lair", async () => {
      expect(lairs.length).toBeGreaterThan(8);
      const { player, lair } = await setup("Далеко");
      await db.pool.query("DELETE FROM player_location WHERE player_id = $1", [player]);
      await expectError(startLairBattle(db.pool, player, lair.id), "location_required");
      const far: LatLng = cellCenter(cellNeighbors(cellNeighbors(cellOf(lair))[0] as string)[0] as string);
      await savePlayerCell(db.pool, player, { lat: far.lat + 0.02, lng: far.lng }, "gps");
      await expectError(startLairBattle(db.pool, player, lair.id), "too_far");
      await savePlayerCell(db.pool, player, cellCenter(cellNeighbors(cellOf(lair))[0] as string), "gps");
      const battle = await startLairBattle(db.pool, player, lair.id);
      expect(battle.status).toBe("active");
    });

    it("locks the squad, waits for the player's move and sets a deadline", async () => {
      const { player, lair } = await setup("Перший бій");
      const before = Date.now();
      const battle = await startLairBattle(db.pool, player, lair.id);
      expect(currentUnit(battle.state)?.side).toBe("a");
      expect(battle.turn_deadline?.getTime()).toBeGreaterThanOrEqual(before + turn - 1000);
      expect(scheduled.some((s) => s.battleId === battle.id)).toBe(true);
      expect((await listCards(db.pool, player)).every((c) => c.battleId === battle.id)).toBe(true);
      // One battle at a time without heroes.
      await expectError(startLairBattle(db.pool, player, lair.id), "too_many_battles");
    });

    it("brings the hero into the battle: its skill bonus and its ability once", async () => {
      const { player, lair } = await setup("Герой у бою");
      const card = await grantCard(db.pool, player, "moss-sentinel", "permanent");
      await promoteHero(db.pool, player, card.id, Date.now() - 3_600_000);
      await db.pool.query(`UPDATE heroes SET level = 2, skills = '{"onslaught": 2}' WHERE card_id = $1`, [card.id]);
      const battle = await startLairBattle(db.pool, player, lair.id);
      expect(battle.state.input.sides.a.hero).toMatchObject({
        id: card.id,
        creatureId: "moss-sentinel",
        level: 2,
        ability: "rally",
      });
      expect(battle.state.input.sides.a.hero?.bonus.attack).toBeCloseTo(0.06, 9);
      const unit = currentUnit(battle.state)?.id as string;
      const after = await submitMove(db.pool, player, battle.id, { type: "hero", unit });
      expect(after.state.log.some((e) => e.type === "hero" && e.side === "a")).toBe(true);
      const next = currentUnit(after.state);
      if (next?.side === "a") {
        await expectError(submitMove(db.pool, player, battle.id, { type: "hero", unit: next.id }), "invalid_move");
      }
    });

    it("runs one battle per hero, each led by a free hero who learns from it", async () => {
      registerBattleRewards();
      const { player, lair } = await setup("Два герої");
      const T = Date.now() - 48 * 3_600_000;
      const heroes = [
        await grantCard(db.pool, player, "moss-sentinel", "permanent"),
        await grantCard(db.pool, player, "willow-healer", "permanent"),
      ];
      await promoteHero(db.pool, player, heroes[0]?.id ?? "", T);
      await promoteHero(db.pool, player, heroes[1]?.id ?? "", T + 24 * 3_600_000);
      const first = await startLairBattle(db.pool, player, lair.id);
      expect(heroes.map((h) => h.id)).toContain(first.hero_id);
      // A second squad for the second battle.
      const spare = await grantCard(db.pool, player, "cog-gunner", "permanent");
      await setSquad(db.pool, player, [{ cardId: spare.id, row: "back", slot: 1 }]);
      const second = await startLairBattle(db.pool, player, lair.id, { quick: true });
      expect(second.hero_id).not.toBeNull();
      expect(second.hero_id).not.toBe(first.hero_id);
      // The quick battle is over: its hero is free again, with XP if it won or lost.
      const led = (await listHeroes(db.pool, player)).find((h) => h.cardId === second.hero_id);
      expect(led?.battleId).toBeNull();
      expect(led?.xp).toBeGreaterThan(0);
      // Two heroes: the first battle and one more may run. A third at once is refused.
      const third = await grantCard(db.pool, player, "cog-gunner", "permanent");
      await setSquad(db.pool, player, [{ cardId: third.id, row: "back", slot: 1 }]);
      // The quick battle may have cleared that lair: go to the next one.
      const next = lairs[lairIndex++] as NearbyObject;
      await savePlayerCell(db.pool, player, next, "gps");
      const again = await startLairBattle(db.pool, player, next.id);
      // The quick battle's hero leads again, unless it lost and is out for a while.
      expect(again.hero_id).toBe(second.winner === "b" ? null : second.hero_id);
      // (A lone fresh card can be wiped out before its first move; then that battle is already over.)
      if (again.status === "active") {
        await expectError(startLairBattle(db.pool, player, next.id), "too_many_battles");
      }
    });

    it("refuses wrong moves and moves out of turn", async () => {
      const { player, lair } = await setup("Неуважний");
      const battle = await startLairBattle(db.pool, player, lair.id);
      const unit = currentUnit(battle.state)?.id as string;
      await expectError(
        submitMove(db.pool, player, battle.id, { type: "attack", unit, target: "nobody" }),
        "invalid_move",
      );
      await expectError(submitMove(db.pool, player, battle.id, { type: "skip", unit: "lair-0" }), "invalid_move");
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Чужак') RETURNING id");
      await expectError(submitMove(db.pool, rows[0]?.id as string, battle.id, { type: "skip", unit }), "not_yours");
    });

    it("moves for the player with their strategy when the clock runs out", async () => {
      const { player, lair } = await setup("Задрімав");
      const start = Date.now();
      const battle = await startLairBattle(db.pool, player, lair.id, { strategy: "defensive" }, start);
      const movesBefore = battle.state.moves.length;
      const expected = chooseAction(battle.state, "defensive");

      const early = await refreshBattle(db.pool, battle.id, start + turn - MINUTE);
      expect(early.state.moves).toHaveLength(movesBefore);

      const late = await refreshBattle(db.pool, battle.id, start + turn + MINUTE);
      expect(late.state.moves[movesBefore]).toEqual(expected);
      if (late.status === "active") {
        expect(late.turn_deadline?.getTime()).toBe((battle.turn_deadline?.getTime() ?? 0) + turn);
      }
    });

    it("plays a quick battle to the end at once, frees the cards and clears a beaten lair", async () => {
      const { player, lair } = await setup("Поспішає");
      const battle = await startLairBattle(db.pool, player, lair.id, { quick: true });
      expect(battle.status).toBe("finished");
      expect(battle.turn_deadline).toBeNull();
      expect(battle.winner).toBe(battle.state.result?.winner);
      expect((await listCards(db.pool, player)).every((c) => c.battleId === null)).toBe(true);
      expect((await getLair(db.pool, lair.id))?.cleared).toBe(battle.winner === "a");
    });

    it("plays to the end by moves, keeps temporary losses, and replays exactly", async () => {
      const { player, lair } = await setup("Гравець");
      const hired = await grantCard(db.pool, player, "cog-gunner", "temporary", 6);
      const cards = await listCards(db.pool, player);
      await setSquad(db.pool, player, [
        { cardId: cards[0]?.id as string, row: "front", slot: 0 },
        { cardId: cards[1]?.id as string, row: "front", slot: 1 },
        { cardId: hired.id, row: "back", slot: 1 },
      ]);
      let battle = await startLairBattle(db.pool, player, lair.id);
      for (let i = 0; i < 500 && battle.status === "active"; i++) {
        battle = await submitMove(db.pool, player, battle.id, chooseAction(battle.state, "aggressive"));
      }
      expect(battle.status).toBe("finished");
      expect(replayBattle(toRecord(battle.state))).toEqual(battle.state);
      const survivors = Math.ceil(Math.max(0, battle.state.units[hired.id]?.hpLeft ?? 0) / 40);
      const after = (await listCards(db.pool, player)).find((c) => c.id === hired.id);
      expect(after?.count ?? 0).toBe(survivors);
      await expectError(submitMove(db.pool, player, battle.id, { type: "skip", unit: "x" }), "finished");
      expect((await getBattle(db.pool, player, battle.id)).status).toBe("finished");
    }, 60_000);
  },
);

describe.skipIf(!hasTestDatabase)("battle API guards", () => {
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

  it("needs a login", async () => {
    expect((await app.inject({ method: "GET", url: "/battles" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/battles", payload: { lairId: "x" } })).statusCode).toBe(401);
  });
});
