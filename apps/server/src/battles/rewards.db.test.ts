import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { listCards } from "../cards/service";
import { loadConfig } from "../config";
import { withTransaction } from "../db/pool";
import { getBalances, getLedger } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { currentPeriod, getObjectsAround, type NearbyObject } from "../world/generation";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { getBattleReward, grantBattleRewards, loadRewardsConfig } from "./rewards";
import { type BattleRow, startLairBattle } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();
const schaan = { lat: 47.1705, lng: 9.514 };

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)(
  "battle rewards (needs TEST_DATABASE_URL and osm2pgsql)",
  () => {
    let db: TestDatabase;
    let app: FastifyInstance;
    let lairs: NearbyObject[] = [];
    let next = 0;

    beforeAll(async () => {
      db = await createTestDatabase();
      await importOsm(db.pool, db.url, fixture, true);
      app = buildApp({ config: loadConfig({}), pool: db.pool }); // registers the reward hook
      lairs = (await getObjectsAround(db.pool, schaan, 2500, currentPeriod())).objects.filter((o) => o.kind === "lair");
    }, 120_000);

    afterAll(async () => {
      await app?.close();
      await db?.drop();
    });

    /** A player next to a fresh lair, in an active battle with it. */
    const battleAt = async (name: string, level?: number) => {
      const lair = lairs[next++] as NearbyObject;
      if (level) await db.pool.query("UPDATE world_objects SET level = $2 WHERE id = $1", [lair.id, level]);
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
        name,
      ]);
      const player = rows[0]?.id as string;
      await listCards(db.pool, player);
      await savePlayerCell(db.pool, player, lair, "gps");
      return { player, battle: await startLairBattle(db.pool, player, lair.id) };
    };
    const asWon = (battle: BattleRow): BattleRow => ({
      ...battle,
      state: { ...battle.state, result: { winner: "a", reason: "eliminated" } },
    });

    it("pays a win once, even when asked again", async () => {
      const { player, battle } = await battleAt("Переможець", 2);
      const won = asWon(battle);
      const first = await withTransaction(db.pool, (client) => grantBattleRewards(client, won));
      const second = await withTransaction(db.pool, (client) => grantBattleRewards(client, won));
      expect(first?.resources.gold).toBe((loadRewardsConfig().lair.resources.gold ?? 0) * 2);
      expect(second).toBeNull();
      expect((await getBalances(db.pool, player)).gold).toBe(first?.resources.gold);
      expect(
        (await getLedger(db.pool, player)).filter((e) => e.reason === "battle_loot" && e.resource === "gold"),
      ).toHaveLength(1);
      expect(await getBattleReward(db.pool, battle.id)).toEqual(first);
    });

    it("gives XP to the cards that fought, and sometimes temporary creatures", async () => {
      const { player, battle } = await battleAt("Учень", 1);
      const reward = await withTransaction(db.pool, (client) => grantBattleRewards(client, asWon(battle)));
      const cards = await listCards(db.pool, player);
      const fought = cards.filter((c) => battle.state.units[c.id]);
      expect(fought.every((c) => c.xp === reward?.xp)).toBe(true);
      if (reward?.recruit) {
        expect(cards.find((c) => c.id === reward.recruitCardId)).toMatchObject({
          kind: "temporary",
          creatureId: reward.recruit.creatureId,
          count: reward.recruit.count,
        });
      }
    });

    it("pays more for a stronger lair", async () => {
      const weak = await battleAt("Слабке лігво", 1);
      const strong = await battleAt("Сильне лігво", 3);
      const a = await withTransaction(db.pool, (client) => grantBattleRewards(client, asWon(weak.battle)));
      const b = await withTransaction(db.pool, (client) => grantBattleRewards(client, asWon(strong.battle)));
      expect(b?.resources.gold).toBe(3 * (a?.resources.gold ?? 0));
      expect(b?.xp).toBe(3 * (a?.xp ?? 0));
    });

    it("a loss pays only a little XP", async () => {
      const { player, battle } = await battleAt("Невдаха", 2);
      const lost: BattleRow = { ...battle, state: { ...battle.state, result: { winner: "b", reason: "eliminated" } } };
      const reward = await withTransaction(db.pool, (client) => grantBattleRewards(client, lost));
      expect(reward?.resources).toEqual({});
      expect(reward?.recruit).toBeNull();
      expect(Object.values(await getBalances(db.pool, player)).every((v) => v === 0)).toBe(true);
    });

    it("is paid automatically when a battle ends", async () => {
      const lair = lairs[next++] as NearbyObject;
      const { rows } = await db.pool.query<{ id: string }>(
        "INSERT INTO players (name) VALUES ('Швидкий') RETURNING id",
      );
      const player = rows[0]?.id as string;
      await listCards(db.pool, player);
      await savePlayerCell(db.pool, player, lair, "gps");
      const battle = await startLairBattle(db.pool, player, lair.id, { quick: true });
      const reward = await getBattleReward(db.pool, battle.id);
      expect(reward).not.toBeNull();
      expect(Object.keys(reward?.resources ?? {}).length > 0).toBe(battle.winner === "a");
    });
  },
);
