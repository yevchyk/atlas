import { fileURLToPath } from "node:url";
import { chooseAction, currentUnit, replayBattle, toRecord } from "@atlas/battle";
import { periodBounds } from "@atlas/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { grantCard, listCards, setSquad } from "../cards/service";
import { auditWallet, getLedger } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { runTogether } from "../test/run-together";
import { currentPeriod, getObjectsAround, type NearbyObject } from "../world/generation";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { loadObjectsConfig } from "../world/objects-config";
import { loadBattleConfig } from "./config";
import { getBattleReward, registerBattleRewards } from "./rewards";
import { type BattleRow, listBattles, refreshBattle, startLairBattle, submitMove } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();
const schaan = { lat: 47.1705, lng: 9.514 };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The error codes of the refused calls. */
const refusals = (results: PromiseSettledResult<unknown>[]) =>
  results.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code?: string }).code] : []));
const accepted = <T>(results: PromiseSettledResult<T>[]) =>
  results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "battle requests in parallel (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let lairs: NearbyObject[] = [];
    let next = 0;
    // Lairs grow by the hour: a fixed moment of the period keeps their size the same on every run.
    const period = currentPeriod();
    const T0 = periodBounds(period, loadObjectsConfig().config.periodHours).start + HOUR;
    const turn = loadBattleConfig().timing.turnSeconds.lair * 1000;

    beforeAll(async () => {
      registerBattleRewards();
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      lairs = (await getObjectsAround(db.pool, schaan, 2500, period)).objects.filter((o) => o.kind === "lair");
    }, 120_000);

    afterAll(async () => {
      await db?.drop();
    });

    /**
     * A player next to a fresh lair, with three stacks of `size` creatures. Battles have a random seed, so
     * the sizes leave a wide margin: "long" battles outlast the first moves, "sure" ones are always won.
     */
    const setup = async (name: string, kind: "long" | "sure", at?: NearbyObject) => {
      const { level, size } = kind === "long" ? { level: 3, size: 20 } : { level: 1, size: 200 };
      const lair = at ?? (lairs[next++] as NearbyObject);
      await db.pool.query("UPDATE world_objects SET level = $2 WHERE id = $1", [lair.id, level]);
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const player = rows[0]?.id as string;
      const squad = [];
      for (const slot of [0, 1, 2]) {
        const card = await grantCard(db.pool, player, "moss-sentinel", "temporary", size);
        squad.push({ cardId: card.id, row: "front" as const, slot });
      }
      await setSquad(db.pool, player, squad);
      await savePlayerCell(db.pool, player, lair, "gps");
      return { player, lair };
    };
    const movesOf = (battle: BattleRow, unit: string) => battle.state.moves.filter((move) => move.unit === unit).length;

    it("starts one battle when the start is sent five times", async () => {
      const { player, lair } = await setup("Нетерплячий", "long");
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => startLairBattle(db.pool, player, lair.id, {}, T0)),
      );
      expect(accepted(results)).toHaveLength(1);
      expect(refusals(results)).toEqual(Array(4).fill("too_many_battles"));
      const battles = await listBattles(db.pool, player);
      expect(battles).toHaveLength(1);
      // The refused starts did not take the squad over or leave it locked for a battle that is not there.
      const fighting = (await listCards(db.pool, player)).filter((card) => card.battleId !== null);
      expect(fighting).toHaveLength(3);
      expect(fighting.every((card) => card.battleId === battles[0]?.id)).toBe(true);
    }, 60_000);

    it("plays a move once when it is sent five times", async () => {
      const { player, lair } = await setup("Подвійний клік", "long");
      const battle = await startLairBattle(db.pool, player, lair.id, {}, T0);
      const unit = currentUnit(battle.state)?.id as string;
      const action = chooseAction(battle.state, "aggressive");
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => submitMove(db.pool, player, battle.id, action, T0)),
      );
      expect(accepted(results)).toHaveLength(1);
      expect(refusals(results)).toEqual(Array(4).fill("invalid_move"));
      const after = await refreshBattle(db.pool, battle.id, T0);
      expect(movesOf(after, unit) - movesOf(battle, unit)).toBe(1);
      expect(after.state).toEqual(accepted(results)[0]?.state);
      expect(replayBattle(toRecord(after.state))).toEqual(after.state);
    }, 60_000);

    it("makes one move for a missed deadline when the timer and the player come together", async () => {
      const { player, lair } = await setup("Таймер і гравець", "long");
      const battle = await startLairBattle(db.pool, player, lair.id, {}, T0);
      const unit = currentUnit(battle.state)?.id as string;
      const late = T0 + turn + MINUTE;
      const results = await Promise.all(Array.from({ length: 5 }, () => refreshBattle(db.pool, battle.id, late)));
      for (const row of results) {
        expect(row.state).toEqual(results[0]?.state);
        expect(movesOf(row, unit) - movesOf(battle, unit)).toBe(1);
        expect(row.turn_deadline?.getTime()).toBe((battle.turn_deadline?.getTime() ?? 0) + turn);
      }
    }, 60_000);

    it("ends a battle and pays for it once when five requests find it over", async () => {
      const { player, lair } = await setup("Фінал", "sure");
      const battle = await startLairBattle(db.pool, player, lair.id, {}, T0);
      // So much later that the strategy plays every remaining move.
      const results = await Promise.all(
        Array.from({ length: 5 }, () => refreshBattle(db.pool, battle.id, T0 + 1_000 * turn)),
      );
      expect(results.map((row) => [row.status, row.winner])).toEqual(Array(5).fill(["finished", "a"]));

      const reward = await getBattleReward(db.pool, battle.id);
      const loot = (await getLedger(db.pool, player)).filter((entry) => entry.reason === "battle_loot");
      expect(Object.fromEntries(loot.map((entry) => [entry.resource, entry.delta]))).toEqual(reward?.resources);
      expect(loot).toHaveLength(Object.keys(reward?.resources ?? {}).length);
      expect(await auditWallet(db.pool, player)).toEqual([]);

      const cards = await listCards(db.pool, player);
      expect(cards.every((card) => card.battleId === null)).toBe(true);
      const fought = cards.filter((card) => battle.state.units[card.id]);
      expect(fought.length).toBeGreaterThan(0);
      expect(fought.map((card) => card.xp)).toEqual(fought.map(() => reward?.xp));
    }, 60_000);

    // Used to fail: the lair was checked only before the lock, so each of the five beat it and was paid.
    it("beats and pays for a lair once when five quick battles start together", async () => {
      const { player, lair } = await setup("Фермер", "sure");
      const results = await runTogether(
        db,
        "battles",
        Array.from({ length: 5 }, () => () => startLairBattle(db.pool, player, lair.id, { quick: true }, T0)),
      );
      const paid = (await getLedger(db.pool, player)).filter(
        (entry) => entry.reason === "battle_loot" && entry.resource === "gold",
      );
      expect({ won: accepted(results).length, paid: paid.length }).toEqual({ won: 1, paid: 1 });
    }, 60_000);

    it("beats and pays for a lair once when three players start quick battles on it together", async () => {
      const first = await setup("Перший", "sure");
      const players = [
        first.player,
        (await setup("Другий", "sure", first.lair)).player,
        (await setup("Третій", "sure", first.lair)).player,
      ];
      const results = await runTogether(
        db,
        "battles",
        players.map((player) => () => startLairBattle(db.pool, player, first.lair.id, { quick: true }, T0)),
      );
      const won = accepted(results);
      expect(won).toHaveLength(1);
      expect(refusals(results)).toEqual(["already_cleared", "already_cleared"]);
      const paid = [];
      for (const player of players) {
        const loot = (await getLedger(db.pool, player)).filter(
          (entry) => entry.reason === "battle_loot" && entry.resource === "gold",
        );
        paid.push(...loot.map(() => player));
      }
      expect(paid).toEqual([won[0]?.player_id]);
      const { rows } = await db.pool.query<{ cleared_by: string }>(
        "SELECT cleared_by FROM world_object_state WHERE object_id = $1",
        [first.lair.id],
      );
      expect(rows).toEqual([{ cleared_by: won[0]?.player_id }]);
    }, 60_000);
  },
);
