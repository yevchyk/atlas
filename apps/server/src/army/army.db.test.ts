import { cellCenter, cellOf, cellSteps, type LatLng, nearbyCells, type Terrain, wildBandAt } from "@atlas/shared";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { setRoleByEmail } from "../auth/roles";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { withTransaction } from "../db/pool";
import { changeWallet, getBalances } from "../economy/wallet";
import { loadFieldContent } from "../field/content";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { getCellTerrain } from "../world/terrain";
import { raiseOwnDwelling, takeFighters } from "./houses";
import { chooseNation, getArmy, meetWild, saveArmy, wildAround } from "./service";

const DAY = 86_400_000;
const place: LatLng = { lat: 50.6199, lng: 26.2516 };

describe.skipIf(!hasTestDatabase)("the army of a player", () => {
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

  const player = async (gold = 0) => {
    count += 1;
    const email = `p${count}@example.com`;
    const { rows } = await db.pool.query<{ id: string }>(
      "INSERT INTO players (name, email) VALUES ($1, $2) RETURNING id",
      [`Гравець ${count}`, email],
    );
    const id = rows[0]?.id as string;
    if (gold > 0) {
      await changeWallet(db.pool, id, { gold, wood: 200, ore: 200, crystal: 20 }, { reason: "dev_grant" });
    }
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
      app.inject({ method, url, cookies, ...(payload ? { payload } : {}) }) as Promise<LightMyRequestResponse>;
    return { id, email, call };
  };

  it("starts with the army of the chosen nation, once", async () => {
    const { id } = await player();
    expect(await getArmy(db.pool, id)).toMatchObject({ nation: null, army: {}, dwellings: [] });
    const first = await chooseNation(db.pool, id, "zona");
    expect(first.army).toEqual(loadFieldContent().campaign.starter.zona);
    expect(first.dwellings.map((d) => d.id)).toEqual(["stalker-den", "dog-yard"]);
    // A change of mind swaps the untouched army for the other one: there is never a second army.
    const second = await chooseNation(db.pool, id, "volnytsia");
    expect(second.nation).toBe("volnytsia");
    expect(second.army).toEqual(loadFieldContent().campaign.starter.volnytsia);
  });

  it("gives the first house for nothing and only one of them, whichever it is", async () => {
    const { id } = await player(5000);
    await chooseNation(db.pool, id, "volnytsia");
    const now = Date.now();
    const costs = async () => (await getArmy(db.pool, id, now)).dwellings.map((d) => [d.id, d.cost]);
    expect(await costs()).toEqual([
      ["kurin", {}],
      ["strilets-yard", {}],
      ["steppe-stable", {}],
      ["mavka-grove", { gold: 2500, wood: 10, crystal: 2 }],
    ]);
    // Two houses asked for at the same moment: one is the gift, the other is paid for.
    await Promise.all(["kurin", "strilets-yard"].map((house) => raiseOwnDwelling(db.pool, id, house, 1, now)));
    expect([3800, 4000]).toContain((await getBalances(db.pool, id)).gold);
    expect((await costs())[2]).toEqual(["steppe-stable", { gold: 1800, wood: 12, ore: 4 }]);
  });

  it("builds for resources, charges a double tap once, and keeps the nation from then on", async () => {
    const { id } = await player(5000);
    await chooseNation(db.pool, id, "volnytsia");
    const now = Date.now();
    await raiseOwnDwelling(db.pool, id, "kurin", 1, now);
    await Promise.all([1, 2, 3].map(() => raiseOwnDwelling(db.pool, id, "strilets-yard", 1, now)));
    expect((await getBalances(db.pool, id)).gold).toBe(3800);
    const view = await getArmy(db.pool, id, now);
    expect(view.canChange).toBe(false);
    expect(view.dwellings.find((d) => d.id === "kurin")).toMatchObject({ level: 1, cost: { gold: 2500, wood: 25 } });
    await expect(chooseNation(db.pool, id, "zona")).rejects.toMatchObject({ code: "nation_settled" });
    await expect(raiseOwnDwelling(db.pool, id, "kurin", 3, now)).rejects.toMatchObject({ code: "max_level" });
    await expect(raiseOwnDwelling(db.pool, id, "dog-yard", 1, now)).rejects.toMatchObject({ code: "unknown_dwelling" });
    await expect(raiseOwnDwelling(db.pool, id, "mavka-grove", 1, now)).rejects.toMatchObject({ code: "needs_card" });
    await raiseOwnDwelling(db.pool, id, "kurin", 2, now);
    await expect(raiseOwnDwelling(db.pool, id, "steppe-stable", 1, now)).rejects.toMatchObject({
      code: "insufficient_resources",
    });
    expect((await getArmy(db.pool, id, now)).dwellings.find((d) => d.id === "steppe-stable")?.level).toBe(0);
  });

  it("sends fighters little by little and never the same one twice", async () => {
    const { id } = await player(5000);
    await chooseNation(db.pool, id, "volnytsia");
    const now = Date.now();
    await raiseOwnDwelling(db.pool, id, "kurin", 1, now);
    // The first eight come with the last nail, then sixty a week; two taps at the same moment share them.
    expect((await takeFighters(db.pool, id, "kurin", now)).taken).toEqual({ kozak: 8 });
    expect((await takeFighters(db.pool, id, "kurin", now)).taken).toEqual({});
    const both = await Promise.all([1, 2].map(() => takeFighters(db.pool, id, "kurin", now + DAY)));
    expect(both.map((r) => r.taken.kozak ?? 0).sort()).toEqual([0, 9]);
    expect((await getArmy(db.pool, id, now + DAY)).army.kozak).toBe(97);
    // The building holds three days of recruits.
    expect((await takeFighters(db.pool, id, "kurin", now + 30 * DAY)).taken.kozak).toBe(26);
    await expect(takeFighters(db.pool, id, "strilets-yard", now)).rejects.toMatchObject({ code: "not_built" });
  });

  it("meets fighters on the map only where the player stands, and lets them rest", async () => {
    const { id } = await player();
    await chooseNation(db.pool, id, "volnytsia");
    expect((await wildAround(db.pool, id)).bands).toBeNull();
    await savePlayerCell(db.pool, id, place, "gps");
    const now = Date.now();
    const { bands } = await wildAround(db.pool, id, now);
    const far = bands?.find((b) => b.steps > 1);
    expect(far).toBeDefined();
    await expect(meetWild(db.pool, id, far?.cell as string, now)).rejects.toMatchObject({ code: "too_far" });

    await savePlayerCell(db.pool, id, cellCenter(far?.cell as string), "gps");
    const tries = await Promise.allSettled([1, 2].map(() => meetWild(db.pool, id, far?.cell as string, now)));
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    const joined = tries.find((t) => t.status === "fulfilled") as PromiseFulfilledResult<
      Awaited<ReturnType<typeof meetWild>>
    >;
    expect(joined.value.taken).toEqual({ [far?.troop as string]: far?.count });
    // The same band is gone for this player, and the next one has to wait.
    const after = await wildAround(db.pool, id, now + 1000);
    expect(after.bands?.some((b) => b.cell === far?.cell)).toBe(false);
    expect(after.restUntil).not.toBeNull();
    // A walk is as good as a rest: some cells away the next one can be called at once.
    const away = nearbyCells(far?.cell as string, 2).find((cell) => cellSteps(cell, far?.cell as string) === 2);
    await savePlayerCell(db.pool, id, cellCenter(away as string), "gps");
    expect((await wildAround(db.pool, id, now + 1000)).restUntil).toBeNull();
    // Only the last meeting is remembered, not a list of places.
    const { rows } = await db.pool.query("SELECT * FROM army_players WHERE player_id = $1", [id]);
    expect(JSON.stringify(rows[0]).match(/89[0-9a-f]{13}/g)).toEqual([far?.cell]);
  });

  it("lets a player call fighters who stand close by, over the border of a cell", async () => {
    const { id } = await player();
    await chooseNation(db.pool, id, "volnytsia");
    await savePlayerCell(db.pool, id, place, "gps");
    const now = Date.now();
    const { bands } = await wildAround(db.pool, id, now);
    const next = bands?.find((b) => b.steps === 1);
    if (!next) throw new Error("nobody in the next cell");
    expect((await meetWild(db.pool, id, next.cell, now)).taken).toEqual({ [next.troop]: next.count });
  });

  it("meets somebody who goes alone only once, wherever the first one is", async () => {
    const { id } = await player();
    await chooseNation(db.pool, id, "volnytsia");
    await savePlayerCell(db.pool, id, place, "gps");
    const { troops, wilds, campaign } = loadFieldContent();
    const { terrain } = await getCellTerrain(db.pool, cellOf(place));
    // Such a meeting is rare: look for the day when it comes.
    let now = Date.now();
    const here = () => wildBandAt(cellOf(place), terrain as Terrain, now, wilds, campaign.wild);
    for (let i = 0; i < 5000 && !troops[here()?.troop ?? ""]?.lone; i++) now += DAY;
    const troop = here()?.troop as string;
    expect(troops[troop]?.lone).toBe(true);
    expect((await wildAround(db.pool, id, now)).bands?.some((b) => b.troop === troop)).toBe(true);
    await db.pool.query("UPDATE army_players SET army = army || $2::jsonb WHERE player_id = $1", [
      id,
      JSON.stringify({ [troop]: 1 }),
    ]);
    expect((await wildAround(db.pool, id, now)).bands?.some((b) => b.troop === troop)).toBe(false);
    await expect(meetWild(db.pool, id, cellOf(place), now)).rejects.toMatchObject({ code: "nobody_here" });
    // Whatever else brings a second one, there is one in the army.
    await withTransaction(db.pool, (client) => saveArmy(client, id, { [troop]: 2, kozak: 5 }));
    expect((await getArmy(db.pool, id)).army).toEqual({ [troop]: 1, kozak: 5 });
  });

  it("forgets where a player was after a few minutes", async () => {
    const { id } = await player();
    await savePlayerCell(db.pool, id, place, "gps");
    await db.pool.query("UPDATE player_location SET updated_at = now() - interval '6 minutes' WHERE player_id = $1", [
      id,
    ]);
    expect((await wildAround(db.pool, id)).bands).toBeNull();
    await expect(meetWild(db.pool, id, cellOf(place))).rejects.toMatchObject({ code: "location_required" });
  });

  describe("the forge", () => {
    const fighter = async () => {
      const { recipe } = { recipe: (await import("../../../../content/models/kozak.json")).default };
      return {
        recipe: { ...recipe, id: "nichnyi", name: "Нічний козак" },
        base: "kozak",
        source: { kind: "building", dwelling: "kurin", perDay: 24 },
      };
    };

    it("opens for admins only", async () => {
      const guest = await app.inject({ method: "PUT", url: "/admin/fighters/nichnyi", payload: await fighter() });
      expect(guest.statusCode).toBe(401);
      const { call } = await player();
      expect((await call("PUT", "/admin/fighters/nichnyi", await fighter())).statusCode).toBe(403);
      expect((await call("DELETE", "/admin/fighters/nichnyi")).statusCode).toBe(403);
      expect((await call("GET", "/fighters")).json()).toEqual({ fighters: [] });
    });

    it("gives a new fighter to players through a building, and stops when it is retired", async () => {
      const admin = await player();
      await setRoleByEmail(db.pool, admin.email, "admin");
      const { id, call } = await player(5000);
      await chooseNation(db.pool, id, "volnytsia");
      const now = Date.now();
      await raiseOwnDwelling(db.pool, id, "kurin", 1, now - DAY);
      await takeFighters(db.pool, id, "kurin", now - DAY);

      const made = await fighter();
      expect((await admin.call("PUT", "/admin/fighters/nichnyi", made)).statusCode).toBe(200);
      expect((await call("GET", "/fighters")).json().fighters[0].fighter.recipe.name).toBe("Нічний козак");
      // He starts to gather when the owner first comes, not from the day the house was built.
      expect((await takeFighters(db.pool, id, "kurin", now)).taken).toEqual({ kozak: 9 });
      expect((await takeFighters(db.pool, id, "kurin", now + DAY)).taken).toMatchObject({ nichnyi: 24 });

      expect((await admin.call("DELETE", "/admin/fighters/nichnyi")).statusCode).toBe(200);
      expect((await takeFighters(db.pool, id, "kurin", now + 2 * DAY)).taken).toEqual({ kozak: 9 });
      const { fighters } = (await call("GET", "/fighters")).json();
      expect(fighters[0]).toMatchObject({ retired: true });
      expect((await getArmy(db.pool, id)).army.nichnyi).toBe(24);
    });

    it("refuses what would break the game", async () => {
      const admin = await player();
      await setRoleByEmail(db.pool, admin.email, "admin");
      const made = await fighter();
      const put = (id: string, body: object) => admin.call("PUT", `/admin/fighters/${id}`, body);
      const kozak = { ...made, recipe: { ...made.recipe, id: "kozak" } };
      expect((await put("kozak", kozak)).json().error).toBe("reserved_id");
      expect((await put("inshyi", made)).statusCode).toBe(400);
      expect((await put("nichnyi", { ...made, base: "nobody" })).json().error).toBe("unknown_troop");
      const nowhere = { ...made, source: { kind: "building", dwelling: "palace", perDay: 3 } };
      expect((await put("nichnyi", nowhere)).json().error).toBe("unknown_dwelling");
      expect((await put("nichnyi", { ...made, skin: "javascript:alert(1)" })).statusCode).toBe(400);
    });
  });

  it("says clearly over HTTP what is missing", async () => {
    const { call } = await player();
    expect((await app.inject({ method: "GET", url: "/army" })).statusCode).toBe(401);
    expect((await call("PUT", "/army/nation", { nation: "wild" })).statusCode).toBe(400);
    expect((await call("POST", "/army/dwellings/kurin/raise", { level: 1 })).json().error).toBe("no_nation");
    await call("PUT", "/army/nation", { nation: "volnytsia" });
    expect((await call("POST", "/army/dwellings/strilets-yard/raise", { level: 1 })).statusCode).toBe(200);
    const poor = await call("POST", "/army/dwellings/kurin/raise", { level: 1 });
    expect(poor.statusCode).toBe(409);
    expect(poor.json()).toMatchObject({ error: "insufficient_resources", missing: { gold: 1000, wood: 10 } });
    expect((await call("POST", "/army/wild", { cell: "nowhere" })).statusCode).toBe(400);
    expect(nearbyCells(cellOf(place), 1)).toHaveLength(7);
  });
});
