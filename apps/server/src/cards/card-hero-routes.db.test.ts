import { randomUUID } from "node:crypto";
import { battleLimit } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { setGarrison } from "../castle/garrison";
import { placeCastle } from "../castle/service";
import { loadConfig } from "../config";
import { loadHeroConfig } from "../heroes/config";
import { promoteHero } from "../heroes/service";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { grantCard, listCards } from "./service";

/**
 * The card, squad, garrison and hero routes over HTTP (cards/routes.ts, heroes/routes.ts and the garrison
 * part of castle/routes.ts): what the client sees when it sends bad input, when the game says no, whose
 * cards it can touch, and what the answers tell about where players are. The rules behind them are tested
 * in cards.db.test.ts, heroes.db.test.ts and card-roles-race.db.test.ts; here only the layer the client
 * talks to. "No castle" on the garrison routes is in castle-routes.db.test.ts.
 */
type Method = "GET" | "POST" | "PUT";
type Call = (method: Method, url: string, payload?: unknown) => Promise<LightMyRequestResponse>;
type Slot = { cardId: string; row: "front" | "back"; slot: number };

const UNKNOWN_UUID = "00000000-0000-4000-8000-000000000000";
const DAY = 86_400_000;

describe.skipIf(!hasTestDatabase)("card, squad, garrison and hero routes over HTTP (needs TEST_DATABASE_URL)", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let devApp: FastifyInstance;
  let lng = 31.0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    devApp = buildApp({ config: loadConfig({ ATLAS_DEV_MODE: "true" }), pool: db.pool });
    await app.ready();
    await devApp.ready();
  });

  afterAll(async () => {
    await app?.close();
    await devApp?.close();
    await db?.drop();
  });

  /** A logged-in player with the starter cards and squad, standing at a fresh spot. */
  const newPlayer = async (name: string, { level = 5, castle = false } = {}) => {
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, level) VALUES ($1, $2) RETURNING id",
      [name, level],
    );
    const id = rows[0]?.id as string;
    const cards = await listCards(db.pool, id);
    lng += 0.05;
    const at = { lat: 50.45, lng };
    await savePlayerCell(db.pool, id, at, "gps");
    if (castle) await placeCastle(db.pool, id, at, "grove-wardens", Date.now() - 2 * DAY);
    const token = await createSession(db.pool, id);
    const via =
      (server: () => FastifyInstance): Call =>
      (method, url, payload) =>
        server().inject({ method, url, payload: payload as object, cookies: { [SESSION_COOKIE]: token } });
    return { id, at, cards: cards.map((c) => c.id), call: via(() => app), dev: via(() => devApp) };
  };

  /** Everything these routes can change for a player, to check that a refusal changed nothing. */
  const stateOf = async (playerId: string) => {
    const squad = await db.pool.query<{ slots: Slot[] }>("SELECT slots FROM player_squads WHERE player_id = $1", [
      playerId,
    ]);
    const castle = await db.pool.query<{ garrison: Slot[] }>("SELECT garrison FROM castles WHERE owner_id = $1", [
      playerId,
    ]);
    const heroes = await db.pool.query<{ card_id: string }>(
      "SELECT card_id FROM heroes WHERE player_id = $1 ORDER BY card_id",
      [playerId],
    );
    const cards = await db.pool.query<{ id: string }>("SELECT id FROM player_cards WHERE player_id = $1 ORDER BY id", [
      playerId,
    ]);
    const changed = await db.pool.query<{ hero_changed_at: Date | null }>(
      "SELECT hero_changed_at FROM players WHERE id = $1",
      [playerId],
    );
    return {
      squad: squad.rows[0]?.slots ?? null,
      garrison: castle.rows[0]?.garrison ?? null,
      heroes: heroes.rows.map((r) => r.card_id),
      cards: cards.rows.map((r) => r.id),
      heroChangedAt: changed.rows[0]?.hero_changed_at ?? null,
    };
  };

  const front = (cardId: string, slot = 0): Slot => ({ cardId, row: "front", slot });
  const back = (cardId: string, slot = 0): Slot => ({ cardId, row: "back", slot });

  describe("who may call", () => {
    it("every route needs a login: 401, and the database is not changed", async () => {
      const requests: [FastifyInstance, Method, string, unknown][] = [
        [app, "GET", "/cards", undefined],
        [app, "GET", "/squad", undefined],
        [app, "PUT", "/squad", { slots: [front(UNKNOWN_UUID)] }],
        [app, "GET", "/heroes", undefined],
        [app, "POST", "/heroes", { cardId: UNKNOWN_UUID }],
        [app, "GET", "/castle/garrison", undefined],
        [app, "PUT", "/castle/garrison", { slots: [] }],
        [devApp, "POST", "/dev/cards/grant", { creature: "cog-gunner" }],
      ];
      const count = async () =>
        (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM player_cards")).rows[0]?.n;
      const before = await count();
      for (const [server, method, url, payload] of requests) {
        const response = await server.inject({ method, url, payload: payload as object });
        expect({ method, url, status: response.statusCode }).toEqual({ method, url, status: 401 });
        expect(response.json()).toMatchObject({ error: "unauthorized" });
      }
      expect(await count()).toBe(before);
    });

    it("the dev card grant is a 404 in production even when logged in, and grants nothing", async () => {
      const { id, call } = await newPlayer("Хитрун");
      const before = await stateOf(id);
      const response = await call("POST", "/dev/cards/grant", { creature: "cog-gunner", temporary: true, count: 500 });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: "not_found" });
      expect(await stateOf(id)).toEqual(before);
    });
  });

  describe("bad input is a 400 and changes nothing", () => {
    it("on PUT /squad and PUT /castle/garrison", async () => {
      const { id, cards, call } = await newPlayer("Неуважний", { castle: true });
      const [a, b, c] = cards as [string, string, string];
      const seven = Array.from({ length: 7 }, (_, i) => ({ cardId: randomUUID(), row: "front", slot: i % 3 }));
      const bodies: unknown[] = [
        undefined,
        {},
        { slots: "all" },
        { slots: null },
        { slots: [{ cardId: a }] },
        { slots: [{ cardId: "not-a-uuid", row: "front", slot: 0 }] },
        { slots: [{ cardId: 42, row: "front", slot: 0 }] },
        { slots: [{ cardId: a, row: "middle", slot: 0 }] },
        { slots: [{ cardId: a, row: "front", slot: 1.5 }] },
        { slots: [{ cardId: a, row: "front", slot: "0" }] },
        { slots: [front(a), back(b), { cardId: c, row: "back", slot: null }] },
        { slots: seven },
      ];
      const before = await stateOf(id);
      for (const url of ["/squad", "/castle/garrison"]) {
        for (const body of bodies) {
          const response = await call("PUT", url, body);
          expect({ url, body, status: response.statusCode }).toEqual({ url, body, status: 400 });
          expect(response.json()).toMatchObject({ error: "invalid_input", message: expect.any(String) });
        }
      }
      expect(await stateOf(id)).toEqual(before);
    });

    it("on POST /heroes and the dev card grant", async () => {
      const { id, cards, call, dev } = await newPlayer("Поспішний");
      const before = await stateOf(id);
      for (const body of [
        undefined,
        {},
        { cardId: "x" },
        { cardId: 7 },
        { cardId: [cards[0]] },
        { card: cards[0] },
        { cardId: `${cards[0]}0` },
      ]) {
        const response = await call("POST", "/heroes", body);
        expect({ body, status: response.statusCode }).toEqual({ body, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input" });
      }
      for (const body of [
        {},
        { creature: "" },
        { creature: 5 },
        { creature: "cog-gunner", temporary: "yes" },
        { creature: "cog-gunner", temporary: true, count: 0 },
        { creature: "cog-gunner", temporary: true, count: 501 },
        { creature: "cog-gunner", temporary: true, count: 2.5 },
      ]) {
        const response = await dev("POST", "/dev/cards/grant", body);
        expect({ body, status: response.statusCode }).toEqual({ body, status: 400 });
        expect(response.json()).toMatchObject({ error: "invalid_input" });
      }
      for (const creature of ["no-such-creature", "../moss-sentinel", "Moss Sentinel"]) {
        const response = await dev("POST", "/dev/cards/grant", { creature });
        expect({ creature, status: response.statusCode }).toEqual({ creature, status: 400 });
        expect(response.json()).toMatchObject({ error: "unknown_creature" });
      }
      expect(await stateOf(id)).toEqual(before);
    });
  });

  describe("PUT /squad: the game's refusals are a 409 with the problems, and the squad stays", () => {
    it("refuses every kind of bad squad", async () => {
      const me = await newPlayer("Командир", { level: 1, castle: true });
      const other = await newPlayer("Сусід");
      const [a, b, c] = me.cards as [string, string, string];
      const extra = (await grantCard(db.pool, me.id, "moss-sentinel", "permanent")).id;
      const hero = (await grantCard(db.pool, me.id, "moss-sentinel", "permanent")).id;
      await promoteHero(db.pool, me.id, hero);
      const defender = (await grantCard(db.pool, me.id, "cog-gunner", "permanent")).id;
      await setGarrison(db.pool, me.id, [front(defender)]);
      const theirs = other.cards[0] as string;

      const cases: [string, Slot[], RegExp][] = [
        ["empty", [], /хоч одна/],
        ["too many for level 1", [front(a, 0), front(b, 1), back(c, 0), back(extra, 1)], /не більше 3/],
        ["the same card twice", [front(a, 0), back(a, 0)], /двічі/],
        ["two cards in one place", [front(a, 1), front(b, 1)], /на одному місці/],
        ["a place off the board", [front(a, 3)], /поза межами/],
        ["a negative place", [front(a, -1)], /поза межами/],
        ["a card that does not exist", [front(UNKNOWN_UUID)], /не твоя/],
        ["another player's card", [front(theirs)], /не твоя/],
        ["a hero", [front(hero)], /герой/],
        ["a garrison card", [front(defender)], /обороняє замок/],
      ];
      const before = await stateOf(me.id);
      for (const [what, slots, problem] of cases) {
        const response = await me.call("PUT", "/squad", { slots });
        expect({ what, status: response.statusCode }).toEqual({ what, status: 409 });
        const body = response.json() as { error: string; problems: string[] };
        expect({ what, error: body.error }).toEqual({ what, error: "invalid_squad" });
        expect(
          body.problems.some((p) => problem.test(p)),
          `${what}: ${body.problems.join("; ")}`,
        ).toBe(true);
      }
      expect(await stateOf(me.id)).toEqual(before);
    });

    it("saves a good squad and GET /squad returns it with the size the level allows", async () => {
      const { cards, call } = await newPlayer("Тактик", { level: 3 });
      const [a, b, c] = cards as [string, string, string];
      const slots = [front(c, 0), front(a, 2), back(b, 1)];
      const saved = await call("PUT", "/squad", { slots });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toEqual({ slots });
      const read = await call("GET", "/squad");
      expect(read.statusCode).toBe(200);
      expect(read.json()).toEqual({ slots, maxCards: 4 });
    });
  });

  describe("PUT /castle/garrison", () => {
    it("refuses cards that cannot defend with 409 invalid_squad, and changes neither garrison nor squad", async () => {
      const me = await newPlayer("Комендант", { level: 1, castle: true });
      const other = await newPlayer("Чужинець", { castle: true });
      const [a, b, c] = me.cards as [string, string, string];
      const extra = (await grantCard(db.pool, me.id, "willow-healer", "permanent")).id;
      const hero = (await grantCard(db.pool, me.id, "moss-sentinel", "permanent")).id;
      await promoteHero(db.pool, me.id, hero);
      const fighting = (await grantCard(db.pool, me.id, "cog-gunner", "temporary", 4)).id;
      await db.pool.query("UPDATE player_cards SET battle_id = $2 WHERE id = $1", [fighting, randomUUID()]);
      await setGarrison(db.pool, me.id, [front(a)]);

      const cases: [string, Slot[], RegExp][] = [
        ["another player's card", [front(other.cards[0] as string)], /не твоя/],
        ["a card that does not exist", [front(UNKNOWN_UUID)], /не твоя/],
        ["a hero", [front(hero)], /герой/],
        ["a card in a battle", [front(fighting)], /у бою/],
        ["the same card twice", [front(b, 0), back(b, 1)], /двічі/],
        ["too many for level 1", [front(a, 0), front(b, 1), back(c, 0), back(extra, 1)], /не більше 3/],
        ["a place off the board", [back(b, 5)], /поза межами/],
      ];
      const before = await stateOf(me.id);
      const theirs = await stateOf(other.id);
      for (const [what, slots, problem] of cases) {
        const response = await me.call("PUT", "/castle/garrison", { slots });
        expect({ what, status: response.statusCode }).toEqual({ what, status: 409 });
        const body = response.json() as { error: string; problems: string[] };
        expect({ what, error: body.error }).toEqual({ what, error: "invalid_squad" });
        expect(
          body.problems.some((p) => problem.test(p)),
          `${what}: ${body.problems.join("; ")}`,
        ).toBe(true);
      }
      expect(await stateOf(me.id)).toEqual(before);
      expect(await stateOf(other.id)).toEqual(theirs);
    });

    it("takes the defenders out of the squad, and an empty garrison (militia) is allowed", async () => {
      const { id, cards, call } = await newPlayer("Вартовий", { castle: true });
      const [a, b] = cards as [string, string];
      const slots = [front(a, 1), back(b, 0)];
      const saved = await call("PUT", "/castle/garrison", { slots });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toEqual({ slots });
      expect((await call("GET", "/castle/garrison")).json()).toEqual({ slots, maxCards: 5 });
      const squad = (await call("GET", "/squad")).json() as { slots: Slot[] };
      expect(squad.slots.map((s) => s.cardId)).not.toEqual(expect.arrayContaining([a]));
      expect(squad.slots.map((s) => s.cardId)).not.toEqual(expect.arrayContaining([b]));
      expect(squad.slots).toHaveLength(1);

      const cleared = await call("PUT", "/castle/garrison", { slots: [] });
      expect(cleared.statusCode).toBe(200);
      expect((await stateOf(id)).garrison).toEqual([]);
    });

    // Known bug: getSquad drops cards that are gone (a temporary card whose creatures all fell), getGarrison
    // does not, and nothing removes them from castles.garrison. The client then shows a ghost defender that
    // GET /cards does not know, and sending the garrison back as shown is refused (409 "не твоя").
    // Sieges are not affected (lockDefenders in battles/service.ts skips such cards). Fix: filter like getSquad does.
    // When fixed, this test starts to "fail": change `it.fails` to `it`.
    it.fails("GET /castle/garrison does not show a card that is gone (as GET /squad does not)", async () => {
      const { id, cards, call } = await newPlayer("Найманий гарнізон", { castle: true });
      const hired = (await grantCard(db.pool, id, "cog-gunner", "temporary", 2)).id;
      const slots = [front(cards[0] as string), back(hired)];
      expect((await call("PUT", "/castle/garrison", { slots })).statusCode).toBe(200);
      // All its creatures fell in a siege: the temporary card is lost for good.
      await db.pool.query("UPDATE player_cards SET count = 0, lost_at = now() WHERE id = $1", [hired]);
      const garrison = (await call("GET", "/castle/garrison")).json().slots as Slot[];
      expect(garrison.map((s) => s.cardId)).toEqual([cards[0]]);
      expect((await call("PUT", "/castle/garrison", { slots: garrison })).statusCode).toBe(200);
    });
  });

  describe("POST /heroes: the game's refusals reach the client with their code, and nothing changes", () => {
    it("404 not_your_card; 409 not_permanent, card_busy, already_hero, too_many_heroes", async () => {
      const me = await newPlayer("Полководець", { castle: true });
      const other = await newPlayer("Інший");
      const { maxHeroes } = loadHeroConfig();
      const lostTemporary = (await grantCard(db.pool, me.id, "cog-gunner", "temporary", 3)).id;
      await db.pool.query("UPDATE player_cards SET lost_at = now() WHERE id = $1", [lostTemporary]);
      const liveTemporary = (await grantCard(db.pool, me.id, "cog-gunner", "temporary", 3)).id;
      const fighting = (await grantCard(db.pool, me.id, "moss-sentinel", "permanent")).id;
      await db.pool.query("UPDATE player_cards SET battle_id = $2 WHERE id = $1", [fighting, randomUUID()]);
      const defender = me.cards[0] as string;
      await setGarrison(db.pool, me.id, [front(defender)]);

      const refuse = async (cardId: string, status: number, error: string) => {
        const before = await stateOf(me.id);
        const response = await me.call("POST", "/heroes", { cardId });
        expect({ cardId, status: response.statusCode, error: response.json().error }).toEqual({
          cardId,
          status,
          error,
        });
        expect(await stateOf(me.id)).toEqual(before);
      };
      const theirsBefore = await stateOf(other.id);
      await refuse(UNKNOWN_UUID, 404, "not_your_card");
      await refuse(other.cards[0] as string, 404, "not_your_card");
      await refuse(lostTemporary, 404, "not_your_card");
      await refuse(liveTemporary, 409, "not_permanent");
      await refuse(fighting, 409, "card_busy");
      await refuse(defender, 409, "card_busy");
      expect(await stateOf(other.id)).toEqual(theirsBefore);

      const promoted: string[] = [];
      for (let i = 0; i < maxHeroes; i++) {
        const card = (await grantCard(db.pool, me.id, "willow-healer", "permanent")).id;
        const response = await me.call("POST", "/heroes", { cardId: card });
        expect(response.statusCode).toBe(201);
        promoted.push(card);
      }
      await refuse(promoted[0] as string, 409, "already_hero");
      await refuse(me.cards[1] as string, 409, "too_many_heroes");
      const listed = (await me.call("GET", "/heroes")).json() as { heroes: { cardId: string }[]; battleLimit: number };
      expect(listed.heroes.map((h) => h.cardId).sort()).toEqual([...promoted].sort());
      expect(listed.battleLimit).toBe(battleLimit(maxHeroes, loadHeroConfig()));
    });

    it("201 with the hero, who leaves the squad; a nomad is then refused with 409 nomad_cooldown and when", async () => {
      const { id, cards, call } = await newPlayer("Кочівник");
      const card = cards[0] as string;
      const promoted = await call("POST", "/heroes", { cardId: card });
      expect(promoted.statusCode).toBe(201);
      const hero = promoted.json().hero as Record<string, unknown>;
      expect(Object.keys(hero).sort()).toEqual([
        "battleId",
        "cardId",
        "creatureId",
        "level",
        "outUntil",
        "promotedAt",
        "returnAfter",
        "xp",
      ]);
      expect(hero).toMatchObject({ cardId: card, level: 1, battleId: null, outUntil: null });

      const list = (await call("GET", "/heroes")).json();
      expect(list).toEqual({
        heroes: [hero],
        maxHeroes: loadHeroConfig().maxHeroes,
        battleLimit: battleLimit(1, loadHeroConfig()),
      });
      expect(((await call("GET", "/squad")).json().slots as Slot[]).map((s) => s.cardId)).not.toContain(card);
      expect(
        ((await call("GET", "/cards")).json().cards as { id: string; hero: boolean }[]).find((c) => c.id === card),
      ).toMatchObject({ hero: true });

      const before = await stateOf(id);
      const again = await call("POST", "/heroes", { cardId: cards[1] });
      expect(again.statusCode).toBe(409);
      const changedAt = before.heroChangedAt as Date;
      const after = new Date(changedAt.getTime() + loadHeroConfig().nomadChangeAfterHours * 3_600_000);
      expect(again.json()).toEqual({
        error: "nomad_cooldown",
        message: expect.any(String),
        after: after.toISOString(),
      });
      expect(await stateOf(id)).toEqual(before);
    });
  });

  describe("ownership and privacy", () => {
    it("GET /cards, /squad, /heroes and /castle/garrison show only my own", async () => {
      const me = await newPlayer("Я", { castle: true });
      const other = await newPlayer("Вона", { castle: true });
      await promoteHero(db.pool, other.id, other.cards[0] as string);
      await setGarrison(db.pool, other.id, [front(other.cards[1] as string)]);
      await promoteHero(db.pool, me.id, me.cards[2] as string);
      await setGarrison(db.pool, me.id, [back(me.cards[0] as string)]);

      const cards = (await me.call("GET", "/cards")).json().cards as { id: string }[];
      expect(cards.map((c) => c.id).sort()).toEqual([...me.cards].sort());
      const squad = (await me.call("GET", "/squad")).json().slots as Slot[];
      expect(squad.map((s) => s.cardId)).toEqual([me.cards[1]]);
      const heroes = (await me.call("GET", "/heroes")).json().heroes as { cardId: string }[];
      expect(heroes.map((h) => h.cardId)).toEqual([me.cards[2]]);
      const garrison = (await me.call("GET", "/castle/garrison")).json().slots as Slot[];
      expect(garrison.map((s) => s.cardId)).toEqual([me.cards[0]]);

      for (const url of ["/cards", "/squad", "/heroes", "/castle/garrison"]) {
        const body = (await me.call("GET", url)).body;
        for (const theirs of [other.id, ...other.cards])
          expect({ url, leaks: body.includes(theirs) }).toEqual({ url, leaks: false });
      }
    });

    it("no answer carries a player id, a cell or coordinates (CLAUDE.md rule 7)", async () => {
      const me = await newPlayer("Мандрівник", { castle: true });
      const other = await newPlayer("Незнайомець", { castle: true });
      await promoteHero(db.pool, me.id, me.cards[2] as string);
      const cells = await db.pool.query<{ cell: string }>(
        "SELECT cell FROM player_location WHERE player_id = ANY($1) UNION SELECT cell FROM castles WHERE owner_id = ANY($1)",
        [[me.id, other.id]],
      );
      const answers: [string, LightMyRequestResponse][] = [
        ["GET /cards", await me.call("GET", "/cards")],
        ["GET /squad", await me.call("GET", "/squad")],
        ["PUT /squad", await me.call("PUT", "/squad", { slots: [front(me.cards[1] as string)] })],
        ["PUT /squad refused", await me.call("PUT", "/squad", { slots: [front(other.cards[0] as string)] })],
        ["GET /heroes", await me.call("GET", "/heroes")],
        ["POST /heroes refused", await me.call("POST", "/heroes", { cardId: other.cards[0] })],
        ["PUT /castle/garrison", await me.call("PUT", "/castle/garrison", { slots: [front(me.cards[0] as string)] })],
        ["GET /castle/garrison", await me.call("GET", "/castle/garrison")],
        ["POST /dev/cards/grant", await me.dev("POST", "/dev/cards/grant", { creature: "cog-gunner" })],
      ];
      const forbiddenKeys = /^(cell|lat|lng|location|playerId|ownerId|owner_id|player_id|x|y)$/i;
      const keysOf = (value: unknown): string[] =>
        Array.isArray(value)
          ? value.flatMap(keysOf)
          : value && typeof value === "object"
            ? Object.entries(value).flatMap(([k, v]) => [k, ...keysOf(v)])
            : [];
      for (const [what, response] of answers) {
        expect({ what, ok: response.statusCode < 500 }).toEqual({ what, ok: true });
        expect({ what, keys: keysOf(response.json()).filter((k) => forbiddenKeys.test(k)) }).toEqual({
          what,
          keys: [],
        });
        for (const secret of [
          me.id,
          other.id,
          ...cells.rows.map((r) => r.cell),
          String(me.at.lng),
          String(other.at.lng),
        ]) {
          expect({ what, leaks: response.body.includes(secret) }).toEqual({ what, leaks: false });
        }
      }
    });
  });
});
