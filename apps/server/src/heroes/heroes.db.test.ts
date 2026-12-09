import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { getSquad, grantCard, listCards, setSquad } from "../cards/service";
import { placeCastle } from "../castle/service";
import { loadConfig } from "../config";
import { withTransaction } from "../db/pool";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadHeroConfig, loadHeroSkills } from "./config";
import {
  assignHero,
  HeroError,
  learnSkill,
  listHeroes,
  playerBattleLimit,
  playerHeroEffects,
  promoteHero,
  releaseHero,
  returnHero,
} from "./service";

const HOUR = 3_600_000;

describe.skipIf(!hasTestDatabase)("heroes (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  const config = loadHeroConfig();
  const T0 = Date.UTC(2026, 11, 1);

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  const newPlayer = async (name: string) => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [name]);
    const id = rows[0]?.id ?? "";
    await listCards(db.pool, id);
    return id;
  };
  const withCastle = async (player: string, lat: number) => {
    const at = { lat, lng: 30.5234 };
    await savePlayerCell(db.pool, player, at, "gps");
    await placeCastle(db.pool, player, at, "grove-wardens");
  };
  const expectError = async (promise: Promise<unknown>, code: HeroError["code"]) => {
    await expect(promise).rejects.toBeInstanceOf(HeroError);
    await expect(promise).rejects.toMatchObject({ code });
  };

  it("makes a permanent card a hero that leaves the squad", async () => {
    const player = await newPlayer("Полководець");
    const squad = await getSquad(db.pool, player);
    const card = squad.slots[0]?.cardId as string;
    const hero = await promoteHero(db.pool, player, card, T0);
    expect(hero).toMatchObject({ cardId: card, level: 1, xp: 0, battleId: null });
    expect(hero.returnAfter).toBe(new Date(T0 + config.returnAfterHours * HOUR).toISOString());
    expect((await getSquad(db.pool, player)).slots.map((s) => s.cardId)).not.toContain(card);
    expect((await listCards(db.pool, player)).find((c) => c.id === card)?.hero).toBe(true);
    await expect(setSquad(db.pool, player, [{ cardId: card, row: "front", slot: 0 }])).rejects.toMatchObject({
      code: "invalid_squad",
    });
    await expectError(promoteHero(db.pool, player, card, T0 + 100 * HOUR), "already_hero");
  });

  it("only from permanent cards of the player, and not too many", async () => {
    const player = await newPlayer("Збирач");
    await withCastle(player, 50.4501);
    const temporary = await grantCard(db.pool, player, "cog-gunner", "temporary", 5);
    await expectError(promoteHero(db.pool, player, temporary.id, T0), "not_permanent");
    const stranger = await newPlayer("Чужий");
    const [theirs] = await listCards(db.pool, stranger);
    await expectError(promoteHero(db.pool, player, theirs?.id ?? "", T0), "not_your_card");
    const cards = await listCards(db.pool, player);
    const permanent = cards.filter((c) => c.kind === "permanent");
    for (let i = permanent.length; i <= config.maxHeroes; i++)
      await grantCard(db.pool, player, "moss-sentinel", "permanent");
    const all = (await listCards(db.pool, player)).filter((c) => c.kind === "permanent");
    for (const card of all.slice(0, config.maxHeroes)) await promoteHero(db.pool, player, card.id, T0);
    expect(await listHeroes(db.pool, player)).toHaveLength(config.maxHeroes);
    expect(await playerBattleLimit(db.pool, player)).toBe(config.maxHeroes);
    await expectError(promoteHero(db.pool, player, all[config.maxHeroes]?.id ?? "", T0), "too_many_heroes");
  });

  it("goes back to the cards only after the pause", async () => {
    const player = await newPlayer("Відставник");
    await withCastle(player, 50.47);
    const card = (await getSquad(db.pool, player)).slots[0]?.cardId as string;
    await promoteHero(db.pool, player, card, T0);
    await expectError(returnHero(db.pool, player, card, T0 + HOUR), "return_cooldown");
    await returnHero(db.pool, player, card, T0 + config.returnAfterHours * HOUR);
    expect(await listHeroes(db.pool, player)).toEqual([]);
    expect((await listCards(db.pool, player)).find((c) => c.id === card)?.hero).toBe(false);
    await expectError(returnHero(db.pool, player, card, T0 + 100 * HOUR), "not_a_hero");
  });

  it("changes heroes only once per pause without a castle (nomad mode)", async () => {
    const player = await newPlayer("Кочівник");
    const [first, second] = (await getSquad(db.pool, player)).slots.map((s) => s.cardId) as [string, string];
    await promoteHero(db.pool, player, first, T0);
    const error = await promoteHero(db.pool, player, second, T0 + HOUR).catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: "nomad_cooldown",
      details: { after: new Date(T0 + config.nomadChangeAfterHours * HOUR).toISOString() },
    });
    await promoteHero(db.pool, player, second, T0 + config.nomadChangeAfterHours * HOUR);
    expect(await listHeroes(db.pool, player)).toHaveLength(2);
  });

  it("does not let a hero leave while it leads a battle", async () => {
    const player = await newPlayer("Зайнятий");
    await withCastle(player, 50.49);
    const card = (await getSquad(db.pool, player)).slots[0]?.cardId as string;
    await promoteHero(db.pool, player, card, T0);
    await db.pool.query("UPDATE heroes SET battle_id = gen_random_uuid() WHERE card_id = $1", [card]);
    await expectError(returnHero(db.pool, player, card, T0 + 100 * HOUR), "hero_busy");
  });

  it("learns skills with the points its level gives", async () => {
    const player = await newPlayer("Учень");
    const card = (await getSquad(db.pool, player)).slots[0]?.cardId as string;
    const fresh = await promoteHero(db.pool, player, card, T0);
    expect(fresh).toMatchObject({ skills: {}, points: 1, freePoints: 1, effects: {} });
    const learned = await learnSkill(db.pool, player, card, "onslaught");
    expect(learned.skills).toEqual({ onslaught: 1 });
    expect(learned.freePoints).toBe(0);
    expect(learned.effects["battle-attack"]).toBeCloseTo(0.03, 9);
    await expectError(learnSkill(db.pool, player, card, "formation"), "no_points");

    await db.pool.query("UPDATE heroes SET level = 6 WHERE card_id = $1", [card]);
    await expectError(learnSkill(db.pool, player, card, "war-cry"), "tier_locked");
    await learnSkill(db.pool, player, card, "formation");
    const opened = await learnSkill(db.pool, player, card, "war-cry");
    expect(opened.skills).toEqual({ onslaught: 1, formation: 1, "war-cry": 1 });
    await learnSkill(db.pool, player, card, "onslaught");
    await learnSkill(db.pool, player, card, "onslaught");
    await expectError(learnSkill(db.pool, player, card, "onslaught"), "max_rank");
    await expectError(learnSkill(db.pool, player, card, "no-such-skill"), "unknown_skill");
    const stranger = await newPlayer("Не той");
    await expectError(learnSkill(db.pool, stranger, card, "thrift"), "not_a_hero");
  });

  it("gives the player the best effect among its heroes outside battle", async () => {
    const player = await newPlayer("Двоє будівничих");
    await withCastle(player, 50.51);
    const [first, second] = (await getSquad(db.pool, player)).slots.map((s) => s.cardId) as [string, string];
    await promoteHero(db.pool, player, first, T0);
    await promoteHero(db.pool, player, second, T0);
    await db.pool.query("UPDATE heroes SET level = 3 WHERE player_id = $1", [player]);
    await learnSkill(db.pool, player, first, "thrift");
    for (let i = 0; i < 3; i++) await learnSkill(db.pool, player, second, "thrift");
    const perRank = loadHeroSkills().skills.find((s) => s.id === "thrift")?.effect.perRank ?? 0;
    expect((await playerHeroEffects(db.pool, player))["build-cost"]).toBeCloseTo(3 * perRank, 9);
  });

  it("is out for a while after a lost battle, and back by itself", async () => {
    const player = await newPlayer("Переможений");
    const card = (await getSquad(db.pool, player)).slots[0]?.cardId as string;
    await promoteHero(db.pool, player, card, T0);
    const battle = (n: number) => `00000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`;
    const lead = (n: number, now: number) =>
      withTransaction(db.pool, (client) => assignHero(client, player, battle(n), now));

    expect(await lead(1, T0 + HOUR)).toBe(card);
    await withTransaction(db.pool, (client) => releaseHero(client, battle(1), true, T0 + 2 * HOUR));
    const back = T0 + 2 * HOUR + config.defeat.outHours * HOUR;
    const [out] = await listHeroes(db.pool, player, T0 + 3 * HOUR);
    expect(out?.battleId).toBeNull();
    expect(Date.parse(out?.outUntil ?? "")).toBe(back);

    // While it is out, battles go without it ("allow")...
    expect(await lead(2, back - 1000)).toBeNull();
    // ...or are refused, if the rules say so.
    config.defeat.withoutHero = "refuse";
    try {
      await expect(lead(3, back - 1000)).rejects.toMatchObject({ code: "no_free_hero" });
      // A player with no heroes at all always fights without one.
      const plain = await newPlayer("Без героїв");
      expect(await withTransaction(db.pool, (client) => assignHero(client, plain, battle(4), T0))).toBeNull();
    } finally {
      config.defeat.withoutHero = "allow";
    }
    expect(await lead(5, back)).toBe(card);
    // A won (or drawn) battle does not take the hero out.
    await withTransaction(db.pool, (client) => releaseHero(client, battle(5), false, back + HOUR));
    expect((await listHeroes(db.pool, player, back + HOUR))[0]?.outUntil).toBeNull();
  });

  describe("over HTTP", () => {
    let app: FastifyInstance;
    beforeAll(async () => {
      app = buildApp({ config: { ...loadConfig(), devMode: true }, pool: db.pool });
      await app.ready();
    });
    afterAll(async () => {
      await app?.close();
    });

    it("needs a login and tells the limits", async () => {
      expect((await app.inject({ method: "GET", url: "/heroes" })).statusCode).toBe(401);
      const login = await app.inject({ method: "POST", url: "/auth/dev-login" });
      const cookie = String(login.headers["set-cookie"]);
      const res = await app.inject({ method: "GET", url: "/heroes", headers: { cookie } });
      expect(res.json()).toMatchObject({ heroes: [], maxHeroes: config.maxHeroes, battleLimit: 1 });
      const bad = await app.inject({ method: "POST", url: "/heroes", headers: { cookie }, payload: { cardId: "x" } });
      expect(bad.statusCode).toBe(400);
      const skills = await app.inject({ method: "GET", url: "/heroes/skills", headers: { cookie } });
      expect(skills.json().branches).toHaveLength(5);
    });
  });
});
