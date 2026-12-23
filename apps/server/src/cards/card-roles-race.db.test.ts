import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getGarrison, setGarrison } from "../castle/garrison";
import { placeCastle } from "../castle/service";
import { loadContent } from "../content";
import { withTransaction } from "../db/pool";
import { auditWallet, changeWallet, getLedger } from "../economy/wallet";
import { loadHeroConfig } from "../heroes/config";
import { assignHero, listHeroes, promoteHero, returnHero } from "../heroes/service";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { runInside } from "../test/run-inside";
import { runTogether } from "../test/run-together";
import { getSquad, grantCard, healCard, listCards, lockSquadForBattle, setSquad } from "./service";

const HOUR = 3_600_000;

/** The error codes of the refused calls. */
const refusals = (results: PromiseSettledResult<unknown>[]) =>
  results.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code?: string }).code] : []));

describe.skipIf(!hasTestDatabase)("card requests in parallel (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let nextLat = 50.4;
  const T0 = Date.UTC(2026, 11, 1);

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  /** A player with the starter cards; returns a card of the starter squad too. */
  const newPlayer = async (name: string) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const player = rows[0]?.id as string;
    const card = (await getSquad(db.pool, player)).slots[0]?.cardId as string;
    return { player, card };
  };
  const withCastle = async (name: string) => {
    const created = await newPlayer(name);
    nextLat += 0.05;
    const at = { lat: nextLat, lng: 30.5234 };
    await savePlayerCell(db.pool, created.player, at, "gps");
    await placeCastle(db.pool, created.player, at, "grove-wardens");
    return created;
  };
  const inSquad = async (player: string, card: string) =>
    (await getSquad(db.pool, player)).slots.some((slot) => slot.cardId === card);
  const inGarrison = async (player: string, card: string) =>
    (await getGarrison(db.pool, player)).slots.some((slot) => slot.cardId === card);
  const isHero = async (player: string, card: string) =>
    (await listHeroes(db.pool, player)).some((hero) => hero.cardId === card);

  it("gives the starter cards once when the first five requests come together", async () => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Перший') RETURNING id");
    const player = rows[0]?.id as string;
    await runTogether(
      db,
      "player_cards",
      Array.from({ length: 5 }, () => () => listCards(db.pool, player)),
    );
    expect(await listCards(db.pool, player)).toHaveLength(loadContent().cards.starter.length);
  });

  it("heals a card and takes the price once when healing is sent five times", async () => {
    const { player, card } = await newPlayer("Лікар");
    const gold = 1000;
    await changeWallet(db.pool, player, { gold }, { reason: "dev_grant" });
    await db.pool.query("UPDATE player_cards SET wounded = 2, wounded_at = $2 WHERE id = $1", [card, new Date(T0)]);
    const results = await runTogether(
      db,
      "player_cards",
      Array.from({ length: 5 }, () => () => healCard(db.pool, player, card, T0)),
    );
    expect(refusals(results)).toEqual(Array(4).fill("not_wounded"));
    expect((await getLedger(db.pool, player)).filter((entry) => entry.reason === "healing")).toHaveLength(1);
    expect(await auditWallet(db.pool, player)).toEqual([]);
    expect((await listCards(db.pool, player, T0)).find((c) => c.id === card)?.wounded).toBe(0);
  });

  it("never makes more heroes than allowed when all are promoted together", async () => {
    const { player } = await withCastle("Багато героїв");
    const { maxHeroes } = loadHeroConfig();
    const cards = [];
    for (let i = 0; i < maxHeroes + 2; i++) cards.push(await grantCard(db.pool, player, "moss-sentinel", "permanent"));
    const results = await runTogether(
      db,
      "heroes",
      cards.map((card) => () => promoteHero(db.pool, player, card.id, T0)),
    );
    expect(refusals(results)).toEqual(Array(2).fill("too_many_heroes"));
    expect(await listHeroes(db.pool, player)).toHaveLength(maxHeroes);
  });

  it("lets a player without a castle change heroes once per pause, however many requests come", async () => {
    const { player, card } = await newPlayer("Кочівник");
    const other = await grantCard(db.pool, player, "moss-sentinel", "permanent");
    const promoted = await runTogether(
      db,
      "heroes",
      [card, other.id].map((id) => () => promoteHero(db.pool, player, id, T0)),
    );
    expect(refusals(promoted)).toEqual(["nomad_cooldown"]);
    const [hero] = await listHeroes(db.pool, player);
    const returned = await runTogether(
      db,
      "heroes",
      Array.from({ length: 3 }, () => () => returnHero(db.pool, player, hero?.cardId ?? "", T0 + 100 * HOUR)),
    );
    expect(refusals(returned)).toEqual(Array(2).fill("nomad_cooldown"));
    expect(await listHeroes(db.pool, player)).toEqual([]);
  });

  // The three known bugs below have one cause: a card has one job at a time (squad, garrison, hero, battle),
  // but the check that it is free is made before the write and not repeated under a lock that all these
  // changes share. Fix: lock the player's row first (promoteHero already does) and check after that.
  // When a bug is fixed, its test starts to "fail": change `it.fails` to `it`.

  // setSquad checks the garrison, then saves; setGarrison in between takes the card, and the save puts it back.
  it.fails("does not leave a card in the squad and in the garrison", async () => {
    const { player, card } = await withCastle("Двоє місць");
    const slots = [{ cardId: card, row: "front" as const, slot: 0 }];
    await runInside(
      db,
      (pool) => setSquad(pool, player, slots),
      "INSERT INTO player_squads (player_id, slots, updated_at)",
      () => setGarrison(db.pool, player, slots),
    );
    expect([await inSquad(player, card), await inGarrison(player, card)].filter(Boolean)).toHaveLength(1);
  });

  // setGarrison checks that the card is not a hero, then saves; promoteHero in between makes it one.
  it.fails("does not leave a hero in the garrison", async () => {
    const { player, card } = await withCastle("Герой на мурах");
    await runInside(
      db,
      (pool) => setGarrison(pool, player, [{ cardId: card, row: "front", slot: 0 }]),
      "UPDATE castles SET garrison",
      () => promoteHero(db.pool, player, card, T0),
    );
    expect([await isHero(player, card), await inGarrison(player, card)].filter(Boolean)).toHaveLength(1);
  });

  // lockCardsForBattle waits for the card while promoteHero holds it, but its "not a hero" condition was
  // evaluated before the wait. The new hero then leads the battle and fights in it as a creature too.
  it.fails("does not send a card into battle as a creature and as its hero at once", async () => {
    const { player, card } = await newPlayer("Сам собі герой");
    const battle = randomUUID();
    const [promotion, start] = await runInside(
      db,
      (pool) => promoteHero(pool, player, card, T0),
      "INSERT INTO heroes",
      () =>
        withTransaction(db.pool, async (client) => ({
          units: (await lockSquadForBattle(client, player, battle)).map((unit) => unit.id),
          hero: await assignHero(client, player, battle, T0),
        })),
    );
    // Either one may be refused, but not both.
    expect([promotion.status, start.status]).toContain("fulfilled");
    const { units, hero } = start.status === "fulfilled" ? start.value : { units: [], hero: null };
    expect(units).not.toContain(hero);
  });
});
