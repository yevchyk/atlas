import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig } from "../config";
import { loadContent } from "../content";
import { withTransaction } from "../db/pool";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import {
  addCardXp,
  CardError,
  getSquad,
  grantCard,
  listCards,
  lockSquadForBattle,
  releaseCardsAfterBattle,
  setSquad,
} from "./service";

describe("content", () => {
  it("loads and validates every content file", () => {
    const content = loadContent();
    expect(content.creatures.length).toBeGreaterThanOrEqual(3);
    expect(content.creatureById.get("moss-sentinel")?.attack).toBe("melee");
  });
});

describe.skipIf(!hasTestDatabase)("cards and squads (needs TEST_DATABASE_URL)", () => {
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

  it("gives a new player the starter set and a first squad, once", async () => {
    const player = await newPlayer("Новачок");
    const cards = await listCards(db.pool, player);
    expect(cards.map((c) => c.creatureId).sort()).toEqual(["cog-gunner", "moss-sentinel", "willow-healer"]);
    expect(cards.every((c) => c.kind === "permanent" && c.level === 1 && c.count === 3)).toBe(true);
    expect(await listCards(db.pool, player)).toHaveLength(3);
    const squad = await getSquad(db.pool, player);
    expect(squad.maxCards).toBe(3);
    expect(squad.slots).toHaveLength(3);
  });

  it("limits the squad by the player's level and checks ownership", async () => {
    const player = await newPlayer("Командир");
    const other = await newPlayer("Чужий");
    const mine = await listCards(db.pool, player);
    const extra = await grantCard(db.pool, player, "moss-sentinel", "permanent");
    const theirs = (await listCards(db.pool, other))[0];
    const slots = [...mine, extra].map((c, i) => ({
      cardId: c.id,
      row: i < 2 ? ("front" as const) : ("back" as const),
      slot: i % 2,
    }));

    await expect(setSquad(db.pool, player, slots)).rejects.toMatchObject({ code: "invalid_squad" });
    await db.pool.query("UPDATE players SET level = 3 WHERE id = $1", [player]);
    expect(await setSquad(db.pool, player, slots)).toHaveLength(4);
    await expect(
      setSquad(db.pool, player, [{ cardId: theirs?.id ?? "", row: "front", slot: 0 }]),
    ).rejects.toBeInstanceOf(CardError);
  });

  it("keeps a card in one battle at a time", async () => {
    const player = await newPlayer("Боєць");
    await listCards(db.pool, player);
    const units = await withTransaction(db.pool, (client) =>
      lockSquadForBattle(client, player, "00000000-0000-4000-8000-0000000000b1"),
    );
    expect(units).toHaveLength(3);
    expect(units.find((u) => u.creatureId === "moss-sentinel")).toMatchObject({ count: 3, row: "front", slot: 1 });
    await expect(
      withTransaction(db.pool, (client) => lockSquadForBattle(client, player, "00000000-0000-4000-8000-0000000000b2")),
    ).rejects.toMatchObject({ code: "card_busy" });
    expect((await listCards(db.pool, player)).every((c) => c.battleId === "00000000-0000-4000-8000-0000000000b1")).toBe(
      true,
    );
    await withTransaction(db.pool, (client) =>
      releaseCardsAfterBattle(client, "00000000-0000-4000-8000-0000000000b1", new Map()),
    );
    expect((await listCards(db.pool, player)).every((c) => c.battleId === null)).toBe(true);
  });

  it("temporary cards lose their dead for good; permanent cards keep theirs as wounded", async () => {
    const player = await newPlayer("Найманець");
    const cards = await listCards(db.pool, player);
    const hired = await grantCard(db.pool, player, "cog-gunner", "temporary", 8);
    const doomed = await grantCard(db.pool, player, "willow-healer", "temporary", 4);
    const permanent = cards[0];
    await setSquad(db.pool, player, [
      { cardId: permanent?.id ?? "", row: "front", slot: 0 },
      { cardId: hired.id, row: "back", slot: 0 },
      { cardId: doomed.id, row: "back", slot: 1 },
    ]);
    const battle = "00000000-0000-4000-8000-0000000000c1";
    await withTransaction(db.pool, (client) => lockSquadForBattle(client, player, battle));
    const { lost } = await withTransaction(db.pool, (client) =>
      releaseCardsAfterBattle(
        client,
        battle,
        new Map([
          [hired.id, 5],
          [doomed.id, 0],
          [permanent?.id ?? "", 0],
        ]),
      ),
    );
    expect(lost).toEqual([doomed.id]);
    const after = await listCards(db.pool, player);
    expect(after.find((c) => c.id === hired.id)?.count).toBe(5);
    expect(after.find((c) => c.id === doomed.id)).toBeUndefined();
    expect(after.find((c) => c.id === permanent?.id)).toMatchObject({ count: 0, wounded: 3 });
    expect((await getSquad(db.pool, player)).slots.map((s) => s.cardId)).not.toContain(doomed.id);
  });

  it("levels cards up with XP and grows permanent stacks", async () => {
    const player = await newPlayer("Ветеран");
    const [card] = await listCards(db.pool, player);
    const leveled = await addCardXp(db.pool, card?.id ?? "", 350);
    expect(leveled).toMatchObject({ level: 3, xp: 350, count: 5 });
  });
});

describe.skipIf(!hasTestDatabase)("card API", () => {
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

  it("needs a login and hides the dev grant", async () => {
    expect((await app.inject({ method: "GET", url: "/cards" })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: "POST", url: "/dev/cards/grant", payload: { creature: "cog-gunner" } })).statusCode,
    ).toBe(404);
  });

  it("serves cards and squads to the logged-in player", async () => {
    const login = await devApp.inject({ method: "POST", url: "/auth/dev-login" });
    const setCookie = login.headers["set-cookie"];
    const cookie = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const cards = (await devApp.inject({ method: "GET", url: "/cards", headers: { cookie } })).json() as {
      cards: Array<{ id: string }>;
    };
    expect(cards.cards).toHaveLength(3);
    const bad = await devApp.inject({
      method: "PUT",
      url: "/squad",
      headers: { cookie },
      payload: {
        slots: [
          { cardId: cards.cards[0]?.id, row: "front", slot: 0 },
          { cardId: cards.cards[0]?.id, row: "front", slot: 1 },
        ],
      },
    });
    expect(bad.statusCode).toBe(409);
    const granted = await devApp.inject({
      method: "POST",
      url: "/dev/cards/grant",
      headers: { cookie },
      payload: { creature: "cog-gunner", temporary: true, count: 6 },
    });
    expect(granted.json()).toMatchObject({ card: { kind: "temporary", count: 6 } });
  });
});
