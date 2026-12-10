import { fileURLToPath } from "node:url";
import { goldValue, plunderCeiling } from "@atlas/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getSquad, grantCard, listCards, setSquad } from "../cards/service";
import { applySiegeLoss, getCastleBuildings, repairBuilding } from "../castle/buildings";
import { loadCastleRules } from "../castle/config";
import { setGarrison } from "../castle/garrison";
import { placeCastle } from "../castle/service";
import { withTransaction } from "../db/pool";
import { changeWallet, getBalances, getLedger } from "../economy/wallet";
import { promoteHero } from "../heroes/service";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { hasOsm2pgsql, importOsm } from "../world/import";
import { BattleError, previewSiege, startSiege } from "./service";

const fixture = fileURLToPath(new URL("../../test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf", import.meta.url));
const osm2pgsqlAvailable = await hasOsm2pgsql();

const spots = [
  { lat: 47.1705, lng: 9.514 },
  { lat: 47.2108, lng: 9.5205 },
  { lat: 47.1076, lng: 9.5276 },
  { lat: 47.2294, lng: 9.5462 },
  { lat: 47.0898, lng: 9.5054 },
  { lat: 47.1557, lng: 9.5104 },
  { lat: 47.0631, lng: 9.5222 },
];
const vaduz = { lat: 47.1393, lng: 9.5228 };

describe.skipIf(!hasTestDatabase || !osm2pgsqlAvailable)("sieges (needs TEST_DATABASE_URL and osm2pgsql)", () => {
  let db: TestDatabase;
  let next = 0;
  const rules = loadCastleRules();

  beforeAll(async () => {
    db = await createTestDatabase();
    await importOsm(db.pool, db.url, fixture, true);
  }, 120_000);

  afterAll(async () => {
    await db?.drop();
  });

  const newPlayer = async (name: string, level = 5) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, $2) RETURNING id",
      [name, level],
    );
    const id = rows[0]?.id ?? "";
    await listCards(db.pool, id);
    return id;
  };
  /** A defender with a castle; returns the castle and its public point. */
  const defender = async (name: string, level = 5) => {
    const player = await newPlayer(name, level);
    const at = spots[next++];
    if (!at) throw new Error("out of spots");
    await savePlayerCell(db.pool, player, at, "gps");
    const castle = await placeCastle(db.pool, player, at, "iron-guild");
    return { player, castle };
  };
  /** An attacker standing at the castle's public point, with money for siege engines. */
  const attacker = async (name: string, castle: { lat: number; lng: number }, level = 5) => {
    const player = await newPlayer(name, level);
    await savePlayerCell(db.pool, player, castle, "gps");
    await changeWallet(db.pool, player, { gold: 100_000, wood: 1000, ore: 1000 }, { reason: "dev_grant" });
    return player;
  };
  const expectError = async (promise: Promise<unknown>, code: BattleError["code"]) => {
    await expect(promise).rejects.toBeInstanceOf(BattleError);
    await expect(promise).rejects.toMatchObject({ code });
  };

  it("needs a level, the 1 km radius, a fresh position and money, and not your own castle", async () => {
    const { player: owner, castle } = await defender("Тверджа");
    expect((await previewSiege(db.pool, owner, castle.id)).problems).toContain("own_castle");

    const novice = await attacker("Новачок", castle, rules.siege.minPlayerLevel - 1);
    expect((await previewSiege(db.pool, novice, castle.id)).problems).toEqual(["level_too_low"]);

    const far = await attacker("Здалеку", castle);
    await savePlayerCell(db.pool, far, vaduz, "gps");
    const tooFar = await previewSiege(db.pool, far, castle.id);
    expect(tooFar.problems).toEqual(["too_far"]);
    expect(tooFar.distance).toBeGreaterThan(rules.siege.radiusMeters);
    await expectError(startSiege(db.pool, far, castle.id), "too_far");

    const stale = await attacker("Без позиції", castle);
    await db.pool.query("DELETE FROM player_location WHERE player_id = $1", [stale]);
    expect((await previewSiege(db.pool, stale, castle.id)).problems).toEqual(["location_required"]);

    const poor = await newPlayer("Без машин");
    await savePlayerCell(db.pool, poor, castle, "gps");
    expect((await previewSiege(db.pool, poor, castle.id)).problems).toEqual(["insufficient_resources"]);
    await expectError(startSiege(db.pool, poor, castle.id), "insufficient_resources");

    const ready = await attacker("Готовий", castle);
    const preview = await previewSiege(db.pool, ready, castle.id);
    expect(preview.problems).toEqual([]);
    expect(preview.distance).toBeLessThanOrEqual(rules.siege.radiusMeters);
    expect(preview.cost).toEqual(rules.siege.engineCost.base);
  }, 60_000);

  it("makes besieging a weaker castle cost more than it could ever take", async () => {
    const { castle } = await defender("Слабкий", 2);
    const strong = await attacker("Сильний", castle, 7);
    const preview = await previewSiege(db.pool, strong, castle.id);
    const ceiling = plunderCeiling({ gold: 2000 }, rules.market.values, rules.siege);
    expect(goldValue(preview.cost, rules.market.values)).toBeGreaterThan(ceiling);
    expect(goldValue(preview.cost, rules.market.values)).toBeGreaterThan(
      goldValue(rules.siege.engineCost.base, rules.market.values),
    );
  }, 60_000);

  it("pays for the engines and fights the garrison, whose cards leave the squad", async () => {
    const { player: owner, castle } = await defender("Гарнізон");
    const [guard] = (await getSquad(db.pool, owner)).slots;
    await setGarrison(db.pool, owner, [{ cardId: guard?.cardId ?? "", row: "front", slot: 1 }]);
    expect((await getSquad(db.pool, owner)).slots.map((s) => s.cardId)).not.toContain(guard?.cardId);
    await expect(
      setSquad(db.pool, owner, [{ cardId: guard?.cardId ?? "", row: "front", slot: 0 }]),
    ).rejects.toMatchObject({ code: "invalid_squad" });
    await expect(promoteHero(db.pool, owner, guard?.cardId ?? "")).rejects.toMatchObject({ code: "card_busy" });

    const enemy = await attacker("Облогівець", castle);
    const before = await getBalances(db.pool, enemy);
    const battle = await startSiege(db.pool, enemy, castle.id);
    expect(battle.kind).toBe("siege");
    expect(battle.target_id).toBe(castle.id);
    expect(battle.turn_deadline).not.toBeNull();
    expect(battle.state.input.sides.b.units.map((u) => u.id)).toEqual([`d:${guard?.cardId}`]);
    expect((await listCards(db.pool, owner)).find((c) => c.id === guard?.cardId)?.battleId).toBe(battle.id);
    const after = await getBalances(db.pool, enemy);
    expect(before.gold - after.gold).toBe(rules.siege.engineCost.base.gold);
    expect((await getLedger(db.pool, enemy)).filter((e) => e.reason === "siege").length).toBeGreaterThan(0);

    // One siege at a time per castle.
    const second = await attacker("Другий", castle);
    expect((await previewSiege(db.pool, second, castle.id)).problems).toContain("under_siege");
    await expectError(startSiege(db.pool, second, castle.id), "under_siege");
  }, 60_000);

  it("is defended by militia when no garrison card can fight, and frees the defenders when over", async () => {
    const { player: owner, castle } = await defender("Без гарнізону");
    const enemy = await attacker("Нальотник", castle);
    const quick = await startSiege(db.pool, enemy, castle.id, { quick: true });
    expect(quick.status).toBe("finished");
    const militia = quick.state.input.sides.b.units;
    expect(militia).toHaveLength(1);
    expect(militia[0]).toMatchObject({ id: "militia-0", creatureId: rules.siege.militia.creature });
    expect(militia[0]?.count).toBe(rules.siege.militia.perTownHallLevel);

    // A garrison sends its cards; after the battle they are free again (and wounded if they fell).
    const [guard] = (await getSquad(db.pool, owner)).slots;
    const extra = await grantCard(db.pool, owner, "moss-sentinel", "permanent");
    await setGarrison(db.pool, owner, [
      { cardId: guard?.cardId ?? "", row: "front", slot: 0 },
      { cardId: extra.id, row: "front", slot: 2 },
    ]);
    // The first siege may have been won: lift its shield for this check.
    await db.pool.query("UPDATE castles SET shield_until = NULL WHERE id = $1", [castle.id]);
    const again = await attacker("Ще раз", castle);
    const battle = await startSiege(db.pool, again, castle.id, { quick: true });
    expect(battle.state.input.sides.b.units.map((u) => u.id).sort()).toEqual(
      [`d:${guard?.cardId}`, `d:${extra.id}`].sort(),
    );
    const cards = await listCards(db.pool, owner);
    for (const id of [guard?.cardId, extra.id]) expect(cards.find((c) => c.id === id)?.battleId).toBeNull();
  }, 60_000);

  describe("a lost siege", () => {
    const HOUR = 3_600_000;

    it("gives the attacker the plunder share, damages buildings, weakens income, then shields", async () => {
      const { player: owner, castle } = await defender("Пограбований");
      await db.pool.query(
        `INSERT INTO castle_buildings (castle_id, building, level)
         VALUES ($1, 'market', 1), ($1, 'infirmary', 1), ($1, 'iron-workshop-1', 1)
         ON CONFLICT DO NOTHING`,
        [castle.id],
      );
      const placed = Date.parse(castle.placedAt);
      const enemy = await attacker("Грабіжник", castle);
      const battle = await startSiege(db.pool, enemy, castle.id);
      // 48 h at 500 a day under the base cap: 1000 gold waiting.
      const at = placed + 48 * HOUR;
      const before = (await getBalances(db.pool, enemy)).gold;
      const loss = await withTransaction(db.pool, (client) => applySiegeLoss(client, castle.id, enemy, battle.id, at));
      expect(loss?.plunder).toEqual({ gold: Math.floor(1000 * rules.siege.plunderShare) });
      expect((await getBalances(db.pool, enemy)).gold - before).toBe(loss?.plunder.gold);
      expect(loss?.damaged).toHaveLength(rules.siege.consequences.damagedBuildings);
      for (const id of loss?.damaged ?? []) expect(rules.siege.consequences.neverDamaged).not.toContain(id);
      // Once per battle.
      expect(
        await withTransaction(db.pool, (client) => applySiegeLoss(client, castle.id, enemy, battle.id, at)),
      ).toBeNull();

      const view = await getCastleBuildings(db.pool, owner, at + HOUR);
      expect(view.income.stored.gold).toBeCloseTo(
        1000 - (loss?.plunder.gold ?? 0) + (500 * rules.siege.consequences.debuffShare) / 24,
        6,
      );
      expect(view.income.perDay).toEqual({ gold: 500 * rules.siege.consequences.debuffShare });
      for (const id of loss?.damaged ?? []) {
        expect(view.buildings.find((b) => b.id === id)).toMatchObject({ level: 1, damaged: true });
      }
      if (loss?.damaged.includes("market")) expect(view.market.rate).toBe(0);
      expect(view.siege.debuffUntil).toBe(loss?.debuffUntil);

      const afterDebuff = Date.parse(loss?.debuffUntil ?? "") + HOUR;
      expect((await getCastleBuildings(db.pool, owner, afterDebuff)).income.perDay).toEqual({ gold: 500 });
      const third = await attacker("Третій", castle);
      expect((await previewSiege(db.pool, third, castle.id, afterDebuff)).problems).toContain("shielded");
      const free = Date.parse(loss?.shieldUntil ?? "") + HOUR;
      expect((await previewSiege(db.pool, third, castle.id, free)).problems).not.toContain("shielded");

      // Repairs bring a building back to work, for a share of its level's cost.
      const [first] = loss?.damaged ?? [];
      await changeWallet(db.pool, owner, { gold: 10_000, wood: 100, ore: 100 }, { reason: "dev_grant" });
      const repaired = await repairBuilding(db.pool, owner, first ?? "", afterDebuff);
      expect(repaired.buildings.find((b) => b.id === first)?.damaged).toBeUndefined();
      await expect(repairBuilding(db.pool, owner, first ?? "", afterDebuff)).rejects.toMatchObject({
        code: "not_damaged",
      });
    }, 60_000);

    it("happens when the attacker wins a siege battle, and not when it loses", async () => {
      const { castle } = await defender("Перевірка");
      const enemy = await attacker("Сильний загін", castle);
      const strong = await Promise.all([0, 1, 2].map(() => grantCard(db.pool, enemy, "cog-gunner", "permanent")));
      await db.pool.query("UPDATE player_cards SET level = 12 WHERE id = ANY($1::uuid[])", [strong.map((c) => c.id)]);
      await setSquad(
        db.pool,
        enemy,
        strong.map((card, i) => ({ cardId: card.id, row: "back" as const, slot: i })),
      );
      const battle = await startSiege(db.pool, enemy, castle.id, { quick: true });
      const { rows } = await db.pool.query("SELECT plunder, damaged FROM siege_results WHERE battle_id = $1", [
        battle.id,
      ]);
      expect(rows).toHaveLength(battle.winner === "a" ? 1 : 0);
    }, 60_000);
  });
});
