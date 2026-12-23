import { battleLimit } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { placeCastle } from "../castle/service";
import { loadConfig } from "../config";
import { loadContent } from "../content";
import { changeWallet, getBalances } from "../economy/wallet";
import { loadHeroConfig } from "../heroes/config";
import { promoteHero } from "../heroes/service";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { grantCard, listCards } from "./service";

/**
 * POST /cards/:id/heal and POST /heroes/:cardId/return over HTTP: the two card actions that
 * card-hero-routes.db.test.ts does not call. The rules behind them are tested in wounds.db.test.ts and
 * heroes.db.test.ts; here only what the client sees: who may call, bad ids, the game's refusals with their
 * status codes, what a refusal leaves untouched, and that nobody can act on another player's card.
 */
type Call = (method: "GET" | "POST", url: string, payload?: unknown) => Promise<LightMyRequestResponse>;

const UNKNOWN_UUID = "00000000-0000-4000-8000-000000000000";
const BATTLE_UUID = "00000000-0000-4000-8000-00000000b001";
const HOUR = 3_600_000;

describe.skipIf(!hasTestDatabase)("card healing and hero return routes over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let lng = 32.0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  /** A logged-in player with the starter cards, standing at a fresh spot. */
  const newPlayer = async (name: string, { castle = false } = {}) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, 5) RETURNING id",
      [name],
    );
    const id = rows[0]?.id as string;
    const cards = await listCards(db.pool, id);
    lng += 0.05;
    const at = { lat: 50.45, lng };
    await savePlayerCell(db.pool, id, at, "gps");
    if (castle) await placeCastle(db.pool, id, at, "grove-wardens", Date.now() - 48 * HOUR);
    const token = await createSession(db.pool, id);
    const call: Call = (method, url, payload) =>
      app.inject({ method, url, payload: payload as object, cookies: { [SESSION_COOKIE]: token } });
    const sentinel = cards.find((c) => c.creatureId === "moss-sentinel")?.id as string;
    return { id, cards: cards.map((c) => c.id), sentinel, call };
  };

  /** Wounds `count` creatures of a permanent card just now (as a lost battle would). */
  const wound = async (cardId: string, count: number) => {
    await db.pool.query("UPDATE player_cards SET wounded = $2, wounded_at = now() WHERE id = $1", [cardId, count]);
  };

  /** Makes a card a hero long enough ago that every pause is over. */
  const oldHero = async (playerId: string, cardId: string) => {
    await promoteHero(db.pool, playerId, cardId);
    const long = new Date(Date.now() - 100 * HOUR);
    await db.pool.query("UPDATE heroes SET promoted_at = $2 WHERE card_id = $1", [cardId, long]);
    await db.pool.query("UPDATE players SET hero_changed_at = $2 WHERE id = $1", [playerId, long]);
  };

  /** Everything these two routes can change for a player, to check that a refusal changed nothing. */
  const stateOf = async (playerId: string) => {
    const cards = await db.pool.query<{ id: string; wounded: number; wounded_at: Date | null }>(
      "SELECT id, wounded, wounded_at FROM player_cards WHERE player_id = $1 ORDER BY id",
      [playerId],
    );
    const heroes = await db.pool.query<{ card_id: string }>(
      "SELECT card_id FROM heroes WHERE player_id = $1 ORDER BY card_id",
      [playerId],
    );
    const player = await db.pool.query<{ hero_changed_at: Date | null }>(
      "SELECT hero_changed_at FROM players WHERE id = $1",
      [playerId],
    );
    const ledger = await db.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM wallet_ledger WHERE player_id = $1",
      [playerId],
    );
    return {
      cards: cards.rows,
      heroes: heroes.rows.map((r) => r.card_id),
      heroChangedAt: player.rows[0]?.hero_changed_at ?? null,
      balances: await getBalances(db.pool, playerId),
      ledger: ledger.rows[0]?.n ?? 0,
    };
  };

  const goldPerCommon = () => loadContent().cards.healing.costPerCreature.common?.gold ?? 0;

  describe("who may call", () => {
    it("both routes need a login: 401, and nothing is healed or returned", async () => {
      const { id, sentinel, cards } = await newPlayer("Без входу");
      await wound(sentinel, 2);
      await changeWallet(db.pool, id, { gold: 1000 }, { reason: "dev_grant" });
      await oldHero(id, cards.find((c) => c !== sentinel) as string);
      const before = await stateOf(id);
      for (const url of [`/cards/${sentinel}/heal`, `/heroes/${before.heroes[0]}/return`]) {
        const response = await app.inject({ method: "POST", url });
        expect({ url, status: response.statusCode }).toEqual({ url, status: 401 });
        expect(response.json()).toMatchObject({ error: "unauthorized" });
        const forged = await app.inject({ method: "POST", url, cookies: { [SESSION_COOKIE]: "forged-token" } });
        expect({ url, status: forged.statusCode }).toEqual({ url, status: 401 });
      }
      expect(await stateOf(id)).toEqual(before);
    });
  });

  describe("POST /cards/:id/heal", () => {
    it("an id that is not a uuid, unknown or another player's card is a 404, and nothing is paid", async () => {
      const me = await newPlayer("Цілитель");
      const other = await newPlayer("Сусід");
      await wound(other.sentinel, 2);
      await changeWallet(db.pool, me.id, { gold: 1000 }, { reason: "dev_grant" });
      await changeWallet(db.pool, other.id, { gold: 1000 }, { reason: "dev_grant" });
      const mine = await stateOf(me.id);
      const theirs = await stateOf(other.id);
      for (const id of ["x", "123", `${me.sentinel}0`, "%20", UNKNOWN_UUID, other.sentinel]) {
        const response = await me.call("POST", `/cards/${id}/heal`);
        expect({ id, status: response.statusCode }).toEqual({ id, status: 404 });
        expect(response.json()).toMatchObject({ error: "not_your_card" });
      }
      expect(await stateOf(me.id)).toEqual(mine);
      expect(await stateOf(other.id)).toEqual(theirs);
    });

    it("a lost card is a 404", async () => {
      const { id, sentinel, call } = await newPlayer("Втратив");
      await wound(sentinel, 1);
      await changeWallet(db.pool, id, { gold: 1000 }, { reason: "dev_grant" });
      await db.pool.query("UPDATE player_cards SET lost_at = now() WHERE id = $1", [sentinel]);
      const before = await stateOf(id);
      const response = await call("POST", `/cards/${sentinel}/heal`);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: "not_your_card" });
      expect(await stateOf(id)).toEqual(before);
    });

    it("the game's refusals are 409 with a code, and change nothing", async () => {
      const { id, sentinel, cards, call } = await newPlayer("Відмова");
      const healthy = cards.find((c) => c !== sentinel) as string;
      const temporary = (await grantCard(db.pool, id, "cog-gunner", "temporary", 5)).id;
      await wound(sentinel, 2);
      const before = await stateOf(id);

      // Not enough gold: the missing amount comes back in `problems`.
      const poor = await call("POST", `/cards/${sentinel}/heal`);
      expect(poor.statusCode).toBe(409);
      expect(poor.json()).toMatchObject({ error: "insufficient_resources", problems: [expect.any(String)] });
      expect(await stateOf(id)).toEqual(before);

      await changeWallet(db.pool, id, { gold: 1000 }, { reason: "dev_grant" });
      const rich = await stateOf(id);
      // Nobody wounded, and a temporary card never has wounded (its dead are simply gone).
      for (const card of [healthy, temporary]) {
        const response = await call("POST", `/cards/${card}/heal`);
        expect({ card, status: response.statusCode }).toEqual({ card, status: 409 });
        expect(response.json()).toMatchObject({ error: "not_wounded" });
      }
      // In a battle right now.
      await db.pool.query("UPDATE player_cards SET battle_id = $2 WHERE id = $1", [sentinel, BATTLE_UUID]);
      const busy = await call("POST", `/cards/${sentinel}/heal`);
      expect(busy.statusCode).toBe(409);
      expect(busy.json()).toMatchObject({ error: "card_busy" });
      await db.pool.query("UPDATE player_cards SET battle_id = NULL WHERE id = $1", [sentinel]);
      expect(await stateOf(id)).toEqual(rich);
    });

    it("heals all wounded at once, charges once, and a second call is a 409", async () => {
      const { id, sentinel, call } = await newPlayer("Лікар");
      await wound(sentinel, 2);
      await changeWallet(db.pool, id, { gold: 1000 }, { reason: "dev_grant" });
      const response = await call("POST", `/cards/${sentinel}/heal`);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ card: { id: sentinel, wounded: 0, healedAt: null } });
      expect((await getBalances(db.pool, id)).gold).toBe(1000 - 2 * goldPerCommon());

      const listed = (await call("GET", "/cards")).json() as { cards: { id: string; wounded: number }[] };
      expect(listed.cards.find((c) => c.id === sentinel)).toMatchObject({ wounded: 0 });

      const after = await stateOf(id);
      const again = await call("POST", `/cards/${sentinel}/heal`);
      expect(again.statusCode).toBe(409);
      expect(again.json()).toMatchObject({ error: "not_wounded" });
      expect(await stateOf(id)).toEqual(after);
    });

    it("pays only for creatures still wounded, after some healed by themselves", async () => {
      const { id, sentinel, call } = await newPlayer("Терплячий");
      const { perHour } = loadContent().cards.healing;
      // Three wounded, long enough ago that exactly one has healed by itself.
      await db.pool.query("UPDATE player_cards SET wounded = 3, wounded_at = $2 WHERE id = $1", [
        sentinel,
        new Date(Date.now() - (1.5 / perHour) * HOUR),
      ]);
      await changeWallet(db.pool, id, { gold: 1000 }, { reason: "dev_grant" });
      const response = await call("POST", `/cards/${sentinel}/heal`);
      expect(response.statusCode).toBe(200);
      expect((await getBalances(db.pool, id)).gold).toBe(1000 - 2 * goldPerCommon());
    });
  });

  describe("POST /heroes/:cardId/return", () => {
    it("an id that is not a uuid, not a hero or another player's hero is a 404, and nothing changes", async () => {
      const me = await newPlayer("Командир");
      const other = await newPlayer("Чужий командир");
      const theirHero = other.cards[0] as string;
      await oldHero(other.id, theirHero);
      const mine = await stateOf(me.id);
      const theirs = await stateOf(other.id);
      for (const id of ["x", "42", `${theirHero}0`, UNKNOWN_UUID, me.cards[0], theirHero]) {
        const response = await me.call("POST", `/heroes/${id}/return`);
        expect({ id, status: response.statusCode }).toEqual({ id, status: 404 });
        expect(response.json()).toMatchObject({ error: "not_a_hero" });
      }
      expect(await stateOf(me.id)).toEqual(mine);
      expect(await stateOf(other.id)).toEqual(theirs);
    });

    it("too soon after promotion is a 409 with the time it becomes possible", async () => {
      const { id, cards, call } = await newPlayer("Нетерплячий", { castle: true });
      const hero = cards[0] as string;
      await promoteHero(db.pool, id, hero);
      const { rows } = await db.pool.query<{ promoted_at: Date }>("SELECT promoted_at FROM heroes WHERE card_id = $1", [
        hero,
      ]);
      const before = await stateOf(id);
      const response = await call("POST", `/heroes/${hero}/return`);
      expect(response.statusCode).toBe(409);
      const after = new Date((rows[0]?.promoted_at.getTime() ?? 0) + loadHeroConfig().returnAfterHours * HOUR);
      expect(response.json()).toMatchObject({ error: "return_cooldown", after: after.toISOString() });
      expect(await stateOf(id)).toEqual(before);
    });

    it("a hero leading a battle is a 409 hero_busy", async () => {
      const { id, cards, call } = await newPlayer("У поході", { castle: true });
      const hero = cards[0] as string;
      await oldHero(id, hero);
      await db.pool.query("UPDATE heroes SET battle_id = $2 WHERE card_id = $1", [hero, BATTLE_UUID]);
      const before = await stateOf(id);
      const response = await call("POST", `/heroes/${hero}/return`);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: "hero_busy" });
      expect(await stateOf(id)).toEqual(before);
    });

    it("without a castle, a recent hero change is a 409 nomad_cooldown with its time", async () => {
      const { id, cards, call } = await newPlayer("Кочівник");
      const hero = cards[0] as string;
      await oldHero(id, hero);
      const changed = new Date(Date.now() - HOUR);
      await db.pool.query("UPDATE players SET hero_changed_at = $2 WHERE id = $1", [id, changed]);
      const before = await stateOf(id);
      const response = await call("POST", `/heroes/${hero}/return`);
      expect(response.statusCode).toBe(409);
      const after = new Date(changed.getTime() + loadHeroConfig().nomadChangeAfterHours * HOUR);
      expect(response.json()).toMatchObject({ error: "nomad_cooldown", after: after.toISOString() });
      expect(await stateOf(id)).toEqual(before);
    });

    it("returns the hero to the cards, answers with the heroes left, and a second call is a 404", async () => {
      const { id, cards, call } = await newPlayer("Повернення", { castle: true });
      const [first, second] = cards as [string, string];
      await oldHero(id, first);
      await oldHero(id, second);
      const response = await call("POST", `/heroes/${first}/return`);
      expect(response.statusCode).toBe(200);
      const body = response.json() as { heroes: { cardId: string }[] };
      expect(body.heroes.map((h) => h.cardId)).toEqual([second]);

      const listed = (await call("GET", "/cards")).json() as { cards: { id: string; hero: boolean }[] };
      expect(listed.cards.find((c) => c.id === first)).toMatchObject({ hero: false });
      expect(listed.cards.find((c) => c.id === second)).toMatchObject({ hero: true });
      const heroes = (await call("GET", "/heroes")).json() as { battleLimit: number };
      expect(heroes.battleLimit).toBe(battleLimit(1, loadHeroConfig()));
      expect((await stateOf(id)).heroChangedAt).not.toBeNull();

      const again = await call("POST", `/heroes/${first}/return`);
      expect(again.statusCode).toBe(404);
      expect(again.json()).toMatchObject({ error: "not_a_hero" });
    });
  });
});
