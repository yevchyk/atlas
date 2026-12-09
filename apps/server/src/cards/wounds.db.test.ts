import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeCastle } from "../castle/service";
import { loadContent } from "../content";
import { withTransaction } from "../db/pool";
import { changeWallet, getBalances } from "../economy/wallet";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { healCard, listCards, lockSquadForBattle, releaseCardsAfterBattle } from "./service";

describe.skipIf(!hasTestDatabase)("wounded permanent cards (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  const newPlayer = async (name: string) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    return rows[0]?.id ?? "";
  };

  const HOUR = 3_600_000;
  let battleNo = 0;
  /** Sends the player's squad into a battle where `card` keeps `survived` creatures, at game time `now`. */
  const fight = async (player: string, card: string, survived: number) => {
    const battle = `00000000-0000-4000-8000-00000000d${String(++battleNo).padStart(3, "0")}`;
    await withTransaction(db.pool, (client) => lockSquadForBattle(client, player, battle));
    await withTransaction(db.pool, (client) => releaseCardsAfterBattle(client, battle, new Map([[card, survived]])));
  };
  const sentinelOf = async (player: string, now?: number) =>
    (await listCards(db.pool, player, now)).find((c) => c.creatureId === "moss-sentinel");

  it("heal by themselves, one creature at a time, at the base rate", async () => {
    const player = await newPlayer("Поранений");
    const card = await sentinelOf(player);
    await fight(player, card?.id ?? "", 1);
    const { perHour } = loadContent().cards.healing;
    const start = Date.parse((await sentinelOf(player))?.healedAt ?? "") - (2 / perHour) * HOUR;
    expect(await sentinelOf(player, start)).toMatchObject({ count: 1, wounded: 2 });
    expect(await sentinelOf(player, start + (1 / perHour) * HOUR + 1000)).toMatchObject({ count: 2, wounded: 1 });
    expect(await sentinelOf(player, start + (2 / perHour) * HOUR + 1000)).toMatchObject({
      count: 3,
      wounded: 0,
      healedAt: null,
    });
  });

  it("keep a card with every creature wounded out of battle", async () => {
    const player = await newPlayer("Без сил");
    const card = await sentinelOf(player);
    await fight(player, card?.id ?? "", 0);
    await expect(
      withTransaction(db.pool, (client) => lockSquadForBattle(client, player, "00000000-0000-4000-8000-0000000000e1")),
    ).rejects.toMatchObject({ code: "card_wounded" });
    expect((await listCards(db.pool, player)).every((c) => c.battleId === null)).toBe(true);
  });

  it("heal faster with an infirmary in the castle", async () => {
    const player = await newPlayer("З лазаретом");
    const at = { lat: 50.4501, lng: 30.5234 };
    await savePlayerCell(db.pool, player, at, "gps");
    await placeCastle(db.pool, player, at, "grove-wardens");
    await db.pool.query(
      "INSERT INTO castle_buildings (castle_id, building, level) SELECT id, 'infirmary', 1 FROM castles WHERE owner_id = $1",
      [player],
    );
    const card = await sentinelOf(player);
    await fight(player, card?.id ?? "", 0);
    const { perHour } = loadContent().cards.healing;
    const healedAt = Date.parse((await sentinelOf(player))?.healedAt ?? "");
    const start = healedAt - (3 / (perHour + 1)) * HOUR;
    expect(await sentinelOf(player, start + (3 / (perHour + 1)) * HOUR + 1000)).toMatchObject({
      wounded: 0,
      count: 3,
    });
  });

  it("heal at once for gold, by rarity and number of wounded", async () => {
    const player = await newPlayer("Лікар");
    const card = await sentinelOf(player);
    await fight(player, card?.id ?? "", 1);
    await expect(healCard(db.pool, player, card?.id ?? "")).rejects.toMatchObject({ code: "insufficient_resources" });
    await changeWallet(db.pool, player, { gold: 1000 }, { reason: "dev_grant" });
    const healed = await healCard(db.pool, player, card?.id ?? "");
    expect(healed).toMatchObject({ count: 3, wounded: 0 });
    const price = loadContent().cards.healing.costPerCreature.common?.gold ?? 0;
    expect((await getBalances(db.pool, player)).gold).toBe(1000 - 2 * price);
    await expect(healCard(db.pool, player, card?.id ?? "")).rejects.toMatchObject({ code: "not_wounded" });
  });
});
