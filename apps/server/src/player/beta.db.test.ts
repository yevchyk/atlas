import {
  type ArmyView,
  cellCenter,
  cellOf,
  chestLoot,
  findIn,
  type HandfulResult,
  type OutpostSite,
  type StepsView,
} from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { raiseOwnDwelling } from "../army/houses";
import { chooseNation, getArmy, meetWild, wildAround } from "../army/service";
import { setRoleByEmail } from "../auth/roles";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { withTransaction } from "../db/pool";
import { changeWallet, getBalances } from "../economy/wallet";
import { loadFieldContent } from "../field/content";
import { savePlayerCell } from "../location/store";
import { loadOutpostConfig } from "../outposts/config";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { loadChestRules } from "../world/chests";
import { loadFindRules, takeFind } from "../world/finds";
import { currentPeriod } from "../world/generation";
import { loadHandfulRules, takeHandful } from "../world/handfuls";
import { loadObjectsConfig } from "../world/objects-config";
import { loadPlayerConfig } from "./config";
import { addPlayerXp } from "./levels";

const DAY = 86_400_000;
const place = { lat: 50.62, lng: 26.25 };

describe.skipIf(!hasTestDatabase)("a new player of the beta", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let count = 0;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const player = async () => {
    count += 1;
    const email = `beta${count}@example.com`;
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, email) VALUES ($1, $2) RETURNING id",
      [`Гравець ${count}`, email],
    );
    const id = rows[0]?.id as string;
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() as T & { error?: string } };
    };
    return { id, email, call };
  };

  describe("first steps", () => {
    it("sees what is done and pays for it once", async () => {
      const { id, call } = await player();
      const before = (await call<StepsView>("GET", "/steps")).body;
      expect(before.steps.every((s) => !s.done && !s.claimed)).toBe(true);
      expect(before.progress).toMatchObject({ level: 1, xp: 0 });
      expect((await call("POST", "/steps/nation/claim")).body.error).toBe("not_done");
      expect((await getBalances(db.pool, id)).gold).toBe(0);

      await chooseNation(db.pool, id, "volnytsia");
      const step = before.steps[0] as StepsView["steps"][number];
      const taps = await Promise.all([1, 2, 3].map(() => call<StepsView>("POST", "/steps/nation/claim")));
      expect(taps.every((t) => t.code === 200)).toBe(true);
      expect((await getBalances(db.pool, id)).gold).toBe(step.reward.gold);
      const after = (await call<StepsView>("GET", "/steps")).body;
      expect(after.steps[0]).toMatchObject({ id: "nation", done: true, claimed: true });
      expect(after.progress.xp).toBe(step.xp);
      expect((await call("POST", "/steps/nothing/claim")).code).toBe(404);
      expect((await app.inject({ method: "GET", url: "/steps" })).statusCode).toBe(401);
    });

    it("gives enough for one more house beside the free one, whatever the nation", () => {
      const { steps } = loadPlayerConfig();
      const before = steps.slice(
        0,
        steps.findIndex((s) => s.check === "dwelling"),
      );
      const { campaign, dwellings } = loadFieldContent();
      // The captain's gift for the first battle, and nothing from the map: the house comes before the first lair.
      const purse: Record<string, number> = { ...campaign.lesson };
      for (const { reward } of before) {
        for (const [r, n] of Object.entries(reward)) purse[r] = (purse[r] ?? 0) + (n ?? 0);
      }
      for (const nation of ["volnytsia", "kniazivstvo", "zona"]) {
        const cheap = dwellings.some(
          (d) =>
            d.nation === nation &&
            !d.needsCard &&
            Object.entries(d.cost[0] ?? {}).every(([r, n]) => (purse[r] ?? 0) >= (n ?? 0)),
        );
        expect(cheap, nation).toBe(true);
      }
    });
  });

  describe("levels", () => {
    it("grow from experience and make room for outposts", async () => {
      const { id, call } = await player();
      const { rules } = loadPlayerConfig();
      const site = async () =>
        (await call<{ site: OutpostSite }>("GET", `/outposts/site?lat=${place.lat}&lng=${place.lng}`)).body.site;
      expect((await site()).limit).toBe(loadOutpostConfig().maxPerPlayer);
      const third = rules.levels[2]?.xp as number;
      await withTransaction(db.pool, (client) => addPlayerXp(client, id, third));
      expect((await call<StepsView>("GET", "/steps")).body.progress).toMatchObject({
        level: 3,
        xp: third,
        from: third,
      });
      const { rows } = await db.pool.query("SELECT level FROM players WHERE id = $1", [id]);
      expect(rows[0].level).toBe(3);
      expect((await site()).limit).toBe(loadOutpostConfig().maxPerPlayer + (rules.levels[2]?.extraOutposts as number));
    });
  });

  describe("outposts on the map", () => {
    it("tell what they would bring, stand, and come down", async () => {
      const { id, call } = await player();
      const at = { lat: 50.7, lng: 26.3 };
      const url = `/outposts/site?lat=${at.lat}&lng=${at.lng}`;
      expect((await call<{ site: OutpostSite }>("GET", url)).body.site.problem).toContain("шукає, де ти");
      await savePlayerCell(db.pool, id, at, "gps");
      const { site } = (await call<{ site: OutpostSite }>("GET", url)).body;
      expect(site).toMatchObject({ problem: null, cost: null, count: 0 });
      const made = (await call<{ outpost: { id: string; rates: object } }>("POST", "/outposts", at)).body.outpost;
      expect(made.rates).toEqual(site.rates);

      const next = (await call<{ site: OutpostSite }>("GET", url)).body.site;
      expect(next.problem).toContain("твій аванпост");
      expect(next.cost).toEqual(loadOutpostConfig().cost);
      const neighbour = await player();
      await savePlayerCell(db.pool, neighbour.id, at, "gps");
      expect((await neighbour.call<{ site: OutpostSite }>("GET", url)).body.site.problem).toContain("хтось інший");

      expect((await neighbour.call("DELETE", `/outposts/${made.id}`)).code).toBe(404);
      expect((await call("DELETE", `/outposts/${made.id}`)).code).toBe(200);
      expect((await call("DELETE", "/outposts/nothing")).code).toBe(404);
      // The first one was free; the next one is not, even in the same place.
      expect((await call("POST", "/outposts", at)).body.error).toBe("insufficient_resources");
    });
  });

  describe("chests", () => {
    const chestAt = async (cell: string, period = currentPeriod()) => {
      count += 1;
      const id = `chest-${count}`;
      const at = cellCenter(cell);
      await db.pool.query(
        `INSERT INTO world_cell_generations (cell, period, terrain, allowed_share, rules_hash)
         VALUES ($1, $2, 'residential', 1, 'test') ON CONFLICT DO NOTHING`,
        [cell, period],
      );
      await db.pool.query(
        `INSERT INTO world_objects (id, cell, period, kind, level, location)
         VALUES ($1, $2, $3, 'chest', 2, ST_SetSRID(ST_MakePoint($5, $4), 4326))`,
        [id, cell, period, at.lat, at.lng],
      );
      return id;
    };

    it("go to the first who comes, and only from near by", async () => {
      const cell = cellOf({ lat: 50.5, lng: 26.1 });
      const id = await chestAt(cell);
      const [first, second] = [await player(), await player()];
      const open = (who: typeof first) => who.call<{ loot: object }>("POST", `/world/chests/${id}/open`);
      expect((await open(first)).body.error).toBe("location_required");
      await savePlayerCell(db.pool, first.id, { lat: 50.6, lng: 26.1 }, "gps");
      expect((await open(first)).body.error).toBe("too_far");
      for (const who of [first, second]) await savePlayerCell(db.pool, who.id, cellCenter(cell), "gps");
      const tries = await Promise.all([open(first), open(second), open(first), open(second)]);
      expect(tries.map((t) => t.code).sort()).toEqual([200, 409, 409, 409]);
      const loot = chestLoot(id, 2, loadChestRules());
      expect(tries.find((t) => t.code === 200)?.body.loot).toEqual(loot);
      const gold = await Promise.all([first, second].map(async (p) => (await getBalances(db.pool, p.id)).gold));
      expect(gold.sort((a, b) => a - b)).toEqual([0, loot.gold]);
      // Who has opened which chest is written down nowhere: the place and the hour would be a map of their walks.
      const { rows } = await db.pool.query(
        `SELECT l.*, o.idempotency_key FROM wallet_ledger l JOIN wallet_operations o ON o.id = l.operation_id
         WHERE l.player_id = ANY($1)`,
        [[first.id, second.id]],
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(rows)).not.toContain(id);
      const { rows: states } = await db.pool.query("SELECT * FROM world_object_state WHERE object_id = $1", [id]);
      expect(states).toMatchObject([{ object_id: id, cleared_by: null }]);
    });

    it("hold old things: a new one goes to its shelf, a known one turns into money, a full shelf brings a prize", async () => {
      const who = await player();
      const rules = loadFindRules();
      const shelf = rules.shelves[0];
      if (!shelf) throw new Error("no shelves");
      // Chests are looked for by what lies in them: the same id always holds the same.
      const holding = (find: string) => {
        for (let i = 0; ; i++)
          if (findIn(`${who.id}-${i}`, 3, rules)?.id === find) return { id: `${who.id}-${i}`, level: 3 };
      };
      const take = (chest: { id: string; level: number }) =>
        withTransaction(db.pool, (client) => takeFind(client, who.id, chest));
      const goldNow = async () => (await getBalances(db.pool, who.id)).gold;
      const [last, ...others] = shelf.finds;
      for (const find of others) {
        expect(await take(holding(find.id))).toEqual({ id: find.id, first: true, prize: null });
      }
      expect(await goldNow()).toBe(0);
      expect(await take(holding(last?.id ?? ""))).toEqual({ id: last?.id, first: true, prize: shelf.prize });
      expect(await goldNow()).toBe(shelf.prize.gold);
      expect(await take({ ...holding(last?.id ?? "") })).toMatchObject({ first: false, prize: null });
      expect(await goldNow()).toBe((shelf.prize.gold ?? 0) + (rules.again.gold ?? 0));
      expect((await who.call<{ found: object }>("GET", "/finds")).body.found).toMatchObject({ [last?.id ?? ""]: 2 });
    });

    it("never gives an empty chest to somebody without a collection", async () => {
      const who = await player();
      const rules = loadFindRules();
      // Chests that would be empty for everybody else.
      const empty = Array.from({ length: 200 }, (_, i) => `none-${i}`).filter((id) => findIn(id, 1, rules) === null);
      const take = (id: string) => withTransaction(db.pool, (client) => takeFind(client, who.id, { id, level: 1 }));
      expect(await take(empty[0] as string)).toMatchObject({ first: true });
      expect(await take(empty[1] as string)).toBeNull();
    });

    it("teach a little, and a new level brings its gift once", async () => {
      const who = await player();
      const { levels } = loadPlayerConfig().rules;
      const need = levels[2]?.xp ?? 0;
      const learn = (xp: number) => withTransaction(db.pool, (client) => addPlayerXp(client, who.id, xp));
      await learn(need);
      const gifts = (levels[1]?.gift.gold ?? 0) + (levels[2]?.gift.gold ?? 0);
      expect(gifts).toBeGreaterThan(0);
      expect((await getBalances(db.pool, who.id)).gold).toBe(gifts);
      await learn(1);
      expect((await getBalances(db.pool, who.id)).gold).toBe(gifts);
    });

    it("are gone with their period, and nothing else opens", async () => {
      const cell = cellOf({ lat: 50.51, lng: 26.12 });
      const who = await player();
      await savePlayerCell(db.pool, who.id, cellCenter(cell), "gps");
      const old = await chestAt(cell, currentPeriod() - 1);
      expect((await who.call("POST", `/world/chests/${old}/open`)).code).toBe(404);
      expect((await who.call("POST", "/world/chests/nothing/open")).code).toBe(404);
    });
  });

  describe("a handful from a mill on the way", () => {
    const cell = cellOf({ lat: 50.4, lng: 26.4 });
    const placeAt = async (kind: string, level = 1, period = currentPeriod()) => {
      count += 1;
      const id = `place-${count}`;
      const at = cellCenter(cell);
      await db.pool.query(
        `INSERT INTO world_cell_generations (cell, period, terrain, allowed_share, rules_hash)
         VALUES ($1, $2, 'residential', 1, 'test') ON CONFLICT DO NOTHING`,
        [cell, period],
      );
      await db.pool.query(
        `INSERT INTO world_objects (id, cell, period, kind, level, location)
         VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($7, $6), 4326))`,
        [id, cell, period, kind, level, at.lat, at.lng],
      );
      return id;
    };
    const walker = async (at = cellCenter(cell)) => {
      const who = await player();
      await savePlayerCell(db.pool, who.id, at, "gps");
      return { ...who, take: (id: string) => who.call<HandfulResult>("POST", `/world/places/${id}/handful`) };
    };
    const { perPeriod } = loadHandfulRules();

    it("is taken once by everybody who comes, and never twice, however fast the fingers are", async () => {
      const mill = await placeAt("sawmill", 2);
      const [first, second] = [await walker(), await walker()];
      const tries = await Promise.all([first.take(mill), first.take(mill), first.take(mill)]);
      expect(tries.map((t) => t.code).sort()).toEqual([200, 409, 409]);
      expect(tries.find((t) => t.code === 200)?.body).toEqual({ gained: { wood: 12 }, left: perPeriod - 1 });
      expect((await getBalances(db.pool, first.id)).wood).toBe(12);
      expect((await second.take(mill)).body.gained).toEqual({ wood: 12 });
    });

    it("needs the player there now, a place of today, and something to take", async () => {
      const [mill, chest] = [await placeAt("sawmill"), await placeAt("chest")];
      const nobody = await player();
      expect((await nobody.call("POST", `/world/places/${mill}/handful`)).body.error).toBe("location_required");
      expect((await (await walker({ lat: 50.41, lng: 26.4 })).take(mill)).body.error).toBe("too_far");
      const who = await walker();
      expect((await who.take(chest)).code).toBe(404);
      expect((await who.take(await placeAt("sawmill", 1, currentPeriod() - 1))).code).toBe(404);
      expect((await who.take("nothing")).code).toBe(404);
    });

    it("comes to an end for the day, and the next period begins anew", async () => {
      const who = await walker();
      const now = Date.now();
      const next = now + loadObjectsConfig().config.periodHours * 3_600_000;
      // Two places can leave the same mark: the second one then looks empty, so there are some to spare.
      const taken: number[] = [];
      while (taken.length < perPeriod) {
        const { code, body } = await who.take(await placeAt("sawmill"));
        if (code === 200) taken.push(body.left);
        else expect(body.error).toBe("already_taken");
      }
      expect(taken).toEqual(Array.from({ length: perPeriod }, (_, i) => perPeriod - 1 - i));
      expect((await who.take(await placeAt("sawmill"))).body.error).toBe("bag_full");
      const tomorrow = await placeAt("sawmill", 1, currentPeriod(next));
      expect(await takeHandful(db.pool, who.id, tomorrow, next)).toMatchObject({ left: perPeriod - 1 });
    });

    it("nothing that is kept tells where the player has been", async () => {
      const who = await walker();
      const mill = await placeAt("sawmill");
      expect((await who.take(mill)).code).toBe(200);
      const kept = await db.pool.query("SELECT * FROM player_handfuls WHERE player_id = $1", [who.id]);
      const journal = await db.pool.query("SELECT ref FROM wallet_ledger WHERE player_id = $1", [who.id]);
      expect(JSON.stringify([kept.rows, journal.rows])).not.toContain(mill);
      expect(JSON.stringify([kept.rows, journal.rows])).not.toContain(cell);
    });
  });

  describe("a nation and its castle", () => {
    const put = (id: string, faction: string, cell: string) =>
      db.pool.query<{ id: string }>(
        `INSERT INTO castles (id, owner_id, faction, cell, cell_center, public_location, placed_at, accrued_at)
         SELECT gen_random_uuid(), $1, $2, $3, p, p, now(), now()
         FROM (SELECT ST_SetSRID(ST_MakePoint(26, 50), 4326) AS p) q RETURNING id`,
        [id, faction, cell],
      );
    const factionOf = async (id: string) =>
      (await db.pool.query("SELECT faction FROM castles WHERE owner_id = $1", [id])).rows[0]?.faction;

    it("the castle takes the nation of its owner and follows a change of mind", async () => {
      const { id, call } = await player();
      const at = { lat: 50.9, lng: 26.6 };
      await savePlayerCell(db.pool, id, at, "gps");
      expect((await call("POST", "/castle", at)).body.error).toBe("no_nation");
      await chooseNation(db.pool, id, "zona");
      expect((await call("POST", "/castle", at)).code).toBe(201);
      expect(await factionOf(id)).toBe("iron-guild");
      await chooseNation(db.pool, id, "kniazivstvo");
      expect(await factionOf(id)).toBe("grove-wardens");
    });

    it("is settled once a building of one nation stands", async () => {
      const { id } = await player();
      await chooseNation(db.pool, id, "zona");
      const { rows } = await put(id, "iron-guild", "test-cell-1");
      expect((await getArmy(db.pool, id)).canChange).toBe(true);
      await db.pool.query(
        "INSERT INTO castle_buildings (castle_id, building, level) VALUES ($1, 'iron-workshop-1', 1)",
        [rows[0]?.id],
      );
      expect((await getArmy(db.pool, id)).canChange).toBe(false);
      await expect(chooseNation(db.pool, id, "volnytsia")).rejects.toMatchObject({ code: "nation_settled" });
    });
  });

  it("meets only so many bands in a day, however far the player walks", async () => {
    const { id } = await player();
    await chooseNation(db.pool, id, "volnytsia");
    const { troops, campaign } = loadFieldContent();
    const { perPeriod, restMinutes, periodHours } = campaign.wild;
    const start = Math.ceil(Date.now() / (periodHours * 3_600_000)) * periodHours * 3_600_000;
    let now = start;
    let met = 0;
    // Back and forth between two bands: the oldest trick there is.
    await savePlayerCell(db.pool, id, place, "gps");
    // Whoever goes alone joins once, so they are no use for the trick.
    const { bands } = await wildAround(db.pool, id, now);
    const two = (bands?.filter((b) => !troops[b.troop]?.lone) ?? []).slice(0, 2).map((b) => b.cell);
    expect(two).toHaveLength(2);
    for (let i = 0; i < perPeriod + 2; i++) {
      const cell = two[i % 2] as string;
      await savePlayerCell(db.pool, id, cellCenter(cell), "gps");
      try {
        await meetWild(db.pool, id, cell, now);
        met += 1;
      } catch (error) {
        expect(["rest", "nobody_here"]).toContain((error as { code: string }).code);
      }
      now += restMinutes * 60_000;
    }
    expect(met).toBe(perPeriod);
    const view = await wildAround(db.pool, id, now);
    expect(Date.parse(view.restUntil as string)).toBe(start + periodHours * 3_600_000);
    // The next day everything starts over.
    const tomorrow = await wildAround(db.pool, id, start + DAY);
    expect(tomorrow.restUntil).toBeNull();
  });

  it("does not let an army with a history change its flag", async () => {
    const { id, call } = await player();
    await chooseNation(db.pool, id, "volnytsia");
    await changeWallet(db.pool, id, { gold: 5000, wood: 50 }, { reason: "dev_grant" });
    await db.pool.query(`UPDATE army_players SET army = army || '{"kozak": 81}' WHERE player_id = $1`, [id]);
    expect((await call<ArmyView>("GET", "/army")).body.canChange).toBe(false);
    expect((await call("PUT", "/army/nation", { nation: "zona" })).body.error).toBe("nation_settled");
    await raiseOwnDwelling(db.pool, id, "kurin", 1);
    expect((await call<StepsView>("GET", "/steps")).body.steps.find((s) => s.id === "dwelling")?.done).toBe(true);
  });

  it("keeps what players write about problems, for admins only", async () => {
    const { call, email } = await player();
    const report = { text: "Кнопка не натискається", screen: "#/castle", device: "Chrome 390x844" };
    expect((await call("POST", "/reports", { ...report, text: " " })).code).toBe(400);
    expect((await call("POST", "/reports", { ...report, lat: 50 })).code).toBe(400);
    expect((await call("POST", "/reports", report)).code).toBe(201);
    expect((await call("GET", "/admin/reports")).code).toBe(403);
    await setRoleByEmail(db.pool, email, "admin");
    const { reports } = (await call<{ reports: Array<{ id: number; done: boolean }> }>("GET", "/admin/reports")).body;
    expect(reports[0]).toMatchObject({ ...report, done: false });
    expect((await call("PUT", `/admin/reports/${reports[0]?.id}`, { done: true })).code).toBe(200);
    expect((await call("PUT", "/admin/reports/999999", { done: true })).code).toBe(404);
    for (let i = 0; i < 19; i++) await call("POST", "/reports", report);
    expect((await call("POST", "/reports", report)).code).toBe(429);
  });
});
