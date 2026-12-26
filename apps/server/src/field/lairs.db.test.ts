import type { FieldBattleReply, FieldStageReply, LairPreview } from "@atlas/battle/field";
import {
  type ArmyView,
  beastLevel,
  boldLoot,
  cellOf,
  fieldMapSchema,
  type LatLng,
  type LeaderView,
  lairLoot,
} from "@atlas/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { CAPTAIN, listLeaders } from "../army/leaders";
import { chooseNation, getArmy } from "../army/service";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { grantCard } from "../cards/service";
import { loadConfig } from "../config";
import { loadHeroConfig } from "../heroes/config";
import { promoteHero } from "../heroes/service";
import { forgetPlaces, loadMemory } from "../location/forget";
import { savePlayerCell } from "../location/store";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { goldBesideLevels } from "../test/gold";
import { drawnTiles, drawTown } from "../test/tiles";
import { getLair } from "../world/lairs";
import { loadFieldContent } from "./content";
import { type FieldBattleRow, lookAtFieldBattle } from "./service";
import type { TileSource } from "./tiles";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe.skipIf(!hasTestDatabase)("battles at lairs", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let tiles: TileSource & { asked: number };
  let silent = false;
  let count = 0;

  beforeAll(async () => {
    db = await createTestDatabase();
    const town = drawnTiles(drawTown(50.62, 26.25));
    tiles = Object.assign(
      async (at: Parameters<TileSource>[0]) => {
        if (silent) throw new Error("no answer");
        tiles.asked += 1;
        return town(at);
      },
      { asked: 0 },
    );
    app = buildApp({ config: loadConfig({}), pool: db.pool, tiles });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const lairAt = async (at: LatLng, level = 1, terrain = "residential") => {
    count += 1;
    const [id, cell] = [`lair-${count}`, cellOf(at)];
    await db.pool.query(
      `INSERT INTO world_cell_generations (cell, period, terrain, allowed_share, rules_hash)
       VALUES ($1, 7, $2, 1, 'test') ON CONFLICT DO NOTHING`,
      [cell, terrain],
    );
    await db.pool.query(
      `INSERT INTO world_objects (id, cell, period, kind, level, location)
       VALUES ($1, $2, 7, 'lair', $3, ST_SetSRID(ST_MakePoint($5, $4), 4326))`,
      [id, cell, level, at.lat, at.lng],
    );
    return id;
  };
  /** Every test has a lair of its own somewhere in the town. */
  const spot = (): LatLng => ({ lat: 50.62 + (count % 5) * 0.0003, lng: 26.25 });

  const player = async (at: LatLng | null) => {
    count += 1;
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Гравець ${count}`,
    ]);
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, "volnytsia");
    if (at) await savePlayerCell(db.pool, id, at, "gps");
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const call = async <T>(method: "GET" | "POST", url: string, payload?: object) => {
      const reply = await app.inject({ method, url, cookies, ...(payload ? { payload } : {}) });
      return { code: reply.statusCode, body: reply.json() as T & { error?: string } };
    };
    return { id, call };
  };
  const small = [
    { troop: "kozak", count: 40 },
    { troop: "strilets", count: 36 },
  ];
  const strong = [
    ...small,
    { troop: "kozak", count: 40 },
    { troop: "strilets", count: 36 },
    { troop: "vershnyk", count: 20 },
  ];

  /** Ends a battle as the test wants it: the engine has its own tests. */
  const end = async (player: string, battle: string, winner: "attacker" | "defender", routed = false) => {
    const { rows } = await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [battle]);
    const { state } = rows[0] as FieldBattleRow;
    state.tick = 5;
    for (const s of state.squads) {
      if (s.side !== winner) s.status = "dead";
      if (routed && s.hero && s.side === winner) s.status = "gone";
    }
    await db.pool.query("UPDATE field_battles SET state = $2, clock_from = $3 WHERE id = $1", [
      battle,
      JSON.stringify({ ...state, phase: "fight" }),
      new Date(Date.now() - 24 * HOUR),
    ]);
    return lookAtFieldBattle(db.pool, player, battle);
  };

  it("shows who sits in a lair and lets only those who stand near attack", async () => {
    const at = spot();
    const lair = await lairAt(at);
    const near = await player(at);
    const view = await near.call<{ lair: LairPreview }>("GET", `/field/lairs/${lair}`);
    expect(view.code).toBe(200);
    expect(view.body.lair).toMatchObject({ level: 1, format: "quick", problem: null });
    expect(view.body.lair.squads.length).toBeGreaterThanOrEqual(2);

    const lost = await player(null);
    expect((await lost.call("POST", `/field/lairs/${lair}`, { squads: small })).body.error).toBe("location_required");
    const far = await player({ lat: at.lat + 0.05, lng: at.lng });
    expect((await far.call("POST", `/field/lairs/${lair}`, { squads: small })).body.error).toBe("too_far");
    expect((await far.call<{ lair: LairPreview }>("GET", `/field/lairs/${lair}`)).body.lair.problem).toMatch(/ближче/);
    expect((await near.call("GET", "/field/lairs/nothing")).code).toBe(404);
  });

  it("fights on the real streets around the lair, the same for everybody", async () => {
    const at = spot();
    const lair = await lairAt(at, 2);
    const [one, two] = [await player(at), await player(at)];
    const asked = tiles.asked;
    const first = await one.call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: strong });
    expect(first.code).toBe(201);
    const { battle } = first.body;
    const { name } = (await one.call<{ lair: LairPreview }>("GET", `/field/lairs/${lair}`)).body.lair;
    expect(battle).toMatchObject({ kind: "lair", name: `${name}, Головна вулиця`, side: "attacker", format: "quick" });
    expect(tiles.asked).toBeGreaterThan(asked);
    const before = tiles.asked;
    const second = await two.call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: small });
    expect(tiles.asked).toBe(before);

    const stage = await one.call<FieldStageReply>("GET", `/field/battles/${battle.id}/stage`);
    expect(stage.code).toBe(200);
    expect(fieldMapSchema.parse(stage.body.map).city).toBe("Дослідне");
    expect(stage.body.stage).toMatchObject({ player: "attacker", attacker: { name: "Вольниця" } });
    // Nothing about the plans or the strength of the enemy.
    expect(Object.keys(stage.body.stage.defender)).toEqual(["name"]);
    expect((await two.call("GET", `/field/battles/${battle.id}/stage`)).code).toBe(404);
    const other = await two.call<FieldStageReply>("GET", `/field/battles/${second.body.battle.id}/stage`);
    expect(other.body.map).toEqual(stage.body.map);

    // The battle can be fought: squads stand on the ground of this field and move when the clock runs.
    const begun = await one.call<{ battle: FieldBattleReply }>("POST", `/field/battles/${battle.id}/begin`, {
      doctrine: "aggressive",
      places: [],
    });
    expect(begun.body.battle).toMatchObject({ tick: 1, status: "active" });
    const later = await lookAtFieldBattle(db.pool, one.id, battle.id, Date.now() + 40 * MINUTE);
    expect(later.state.tick).toBeGreaterThan(30);
  });

  it("does not let one army be in two places, nor two armies at one lair", async () => {
    const at = spot();
    const lair = await lairAt(at);
    const { call } = await player(at);
    expect((await call("POST", `/field/lairs/${lair}`, { squads: small })).code).toBe(201);
    expect((await call("POST", `/field/lairs/${lair}`, { squads: small })).body.error).toBe("already_there");
    expect(
      (await call("POST", `/field/lairs/${await lairAt(at)}`, { squads: [...strong, ...strong] })).body.error,
    ).toBe("not_enough_fighters");
  });

  it("pays the treasure of the lair once, clears it, and teaches the captain", async () => {
    const at = spot();
    const lair = await lairAt(at, 3);
    const { id, call } = await player(at);
    const { battle } = (await call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: strong }))
      .body;
    expect(battle.view.squads.filter((s) => s.side === "attacker" && s.hero)).toMatchObject([
      { hero: { id: CAPTAIN, name: "Ярема Сивий" } },
    ]);
    expect((await listLeaders(db.pool, id))[0]).toMatchObject({ id: CAPTAIN, battleId: battle.id });
    const gold = await goldBesideLevels(db.pool, id);

    const over = await end(id, battle.id, "attacker");
    const { campaign } = loadFieldContent();
    const { xp } = campaign.lair.levels[2] as (typeof campaign.lair.levels)[number];
    const loot = { ...lairLoot({ id: lair, level: 3 }, campaign.lair) };
    // Every kind of beasts beaten for the first time adds a little, and is remembered.
    const kinds = new Set(over.state.squads.filter((s) => s.side === "defender").map((s) => s.troop));
    expect(new Set(over.result?.firsts)).toEqual(kinds);
    loot.gold = (loot.gold ?? 0) + kinds.size * (campaign.firstWin.gold ?? 0);
    // Three squads against a big lair are a small army, and that is paid too.
    const more = boldLoot(lairLoot({ id: lair, level: 3 }, campaign.lair), campaign.lair);
    expect(over.result?.bold).toEqual(more);
    for (const [id, n] of Object.entries(more) as Array<[keyof typeof loot, number]>) loot[id] = (loot[id] ?? 0) + n;
    const { bestiary } = await getArmy(db.pool, id);
    for (const kind of kinds) {
      expect(bestiary[kind]?.won).toBe(1);
      expect(bestiary[kind]?.felled).toBeGreaterThan(0);
    }
    expect(over).toMatchObject({ status: "finished", winner: "attacker", result: { loot } });
    expect(over.result?.leader).toEqual({ name: "Ярема Сивий", xp, out: false });
    expect(await goldBesideLevels(db.pool, id)).toBe(gold + (loot.gold ?? 0));
    expect((await getLair(db.pool, lair))?.cleared).toBe(true);
    const next = await player(at);
    expect((await next.call("POST", `/field/lairs/${lair}`, { squads: small })).body.error).toBe("already_cleared");

    const captain = (await listLeaders(db.pool, id))[0] as LeaderView;
    expect(captain).toMatchObject({ battleId: null, outUntil: null });
    // Looking again pays nothing more.
    await lookAtFieldBattle(db.pool, id, battle.id);
    expect(await goldBesideLevels(db.pool, id)).toBe(gold + (loot.gold ?? 0));
  });

  it("lets the beast of the day follow whoever beats it for the first time", async () => {
    const at = spot();
    const { lair: rules } = loadFieldContent().campaign;
    const { id, call } = await player(at);
    const names: string[] = [];
    for (let i = 0; i < 2; i++) {
      const lair = await lairAt(at, beastLevel(rules));
      const { name } = (await call<{ lair: LairPreview }>("GET", `/field/lairs/${lair}`)).body.lair;
      const { battle } = (await call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: small }))
        .body;
      const great = battle.view.squads.find((s) => s.side === "defender")?.troop as string;
      expect(battle.name).toContain(name);
      const had = (await getArmy(db.pool, id)).army[great] ?? 0;
      const over = await end(id, battle.id, "attacker");
      const { joins } = rules.beast.troops.find((b) => b.troop === great) as { joins: number };
      // Whoever has one like it gets no second one.
      if (had === 0) expect(over.result?.joined).toEqual({ [great]: joins });
      else expect(over.result?.joined).not.toEqual({ [great]: joins });
      names.push(name);
    }
    expect(names).toHaveLength(2);
  });

  it("leaves a golden card of any house after the beast of the day, sooner or later", async () => {
    const at = spot();
    const { lair: rules } = loadFieldContent().campaign;
    const { id, call } = await player(at);
    const native = (await getArmy(db.pool, id)).nation;
    let golden: string | null = null;
    // Thirty-five of a hundred: forty times without one happen once in thirty million.
    for (let i = 0; i < 40 && golden === null; i++) {
      const lair = await lairAt(at, beastLevel(rules));
      const { battle } = (await call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: small }))
        .body;
      const { result } = await end(id, battle.id, "attacker");
      if (result?.golden) golden = result.card;
      // Without the gold it can only be a hidden house of the own nation.
      else if (result?.card)
        expect(loadFieldContent().dwellings.find((d) => d.id === result.card)?.nation).toBe(native);
    }
    expect(golden).not.toBeNull();
    expect((await getArmy(db.pool, id)).dwellings.find((d) => d.id === golden)).toMatchObject({ level: 0, open: true });
  });

  it("sends a routed leader to rest and lets a hero card lead the next battle", async () => {
    const at = spot();
    const { id, call } = await player(at);
    const card = await grantCard(db.pool, id, "moss-sentinel", "permanent");
    await promoteHero(db.pool, id, card.id);
    await db.pool.query("UPDATE heroes SET level = 3 WHERE card_id = $1", [card.id]);
    const attack = async (leader?: string) =>
      call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${await lairAt(at)}`, {
        squads: [
          { troop: "kozak", count: 20 },
          { troop: "strilets", count: 20 },
        ],
        ...(leader ? { leader } : {}),
      });

    // The first battles forgive: whoever has just lost may try again at once, and not alone.
    for (let i = 0; i < loadFieldContent().campaign.novice.battles; i++) {
      const { battle } = (await attack(CAPTAIN)).body;
      expect((await end(id, battle.id, "defender")).result?.leader).toMatchObject({ out: false });
    }
    const first = (await attack(CAPTAIN)).body.battle;
    const lost = await end(id, first.id, "defender");
    expect(lost.result?.leader).toMatchObject({ out: true, xp: 10 });
    const [captain] = (await getArmy(db.pool, id)).leaders;
    const rest = new Date(captain?.outUntil ?? 0).getTime() - Date.now();
    expect(rest / HOUR).toBeCloseTo(loadHeroConfig().defeat.outHours, 1);
    expect((await attack(CAPTAIN)).body.error).toBe("leader_busy");

    // Nobody is named: the hero card takes over, and its experience brings more mana.
    const second = (await attack()).body.battle;
    const led = second.view.squads.find((s) => s.side === "attacker" && s.hero);
    expect(led?.hero).toMatchObject({ id: card.id, model: "moss-sentinel" });
    const { rules, campaign } = loadFieldContent();
    expect(second.view.sides.attacker.mana).toBe(rules.mana.start + 2 * campaign.leaders.manaPerLevel);
    expect(((await call<ArmyView>("GET", "/army")).body.leaders ?? []).map((l) => l.battleId)).toEqual([
      null,
      second.id,
    ]);

    // A third battle is led by nobody: fewer orders, no magic.
    const third = (await attack()).body.battle;
    expect(third.view.squads.some((s) => s.side === "attacker" && s.hero)).toBe(false);
    expect(third.view.sides.attacker.cap).toBe(rules.command.leaderCap);
  });

  it("takes a ready field when the map service is silent, and asks again next time", async () => {
    const at = spot();
    const lair = await lairAt(at);
    const [one, two] = [await player(at), await player(at)];
    silent = true;
    const spare = (await one.call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: small }))
      .body;
    silent = false;
    expect(spare.battle).toMatchObject({ kind: "lair" });
    expect(spare.battle.name).not.toContain("вулиця");
    const stage = await one.call<FieldStageReply>("GET", `/field/battles/${spare.battle.id}/stage`);
    expect(stage.body.map.id).toBe("rynok");
    const real = await two.call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: small });
    expect(real.body.battle.name).toContain(", Головна вулиця");
  });

  it("cuts the first battle's field around the player's cell, not around the player", async () => {
    const at = { lat: 50.62, lng: 26.25 };
    const [one, other, nowhere] = [await player(at), await player({ ...at, lat: at.lat + 0.0001 }), await player(null)];
    const field = await one.call<{ map: unknown }>("GET", "/field/first");
    expect(field.code).toBe(200);
    const map = fieldMapSchema.parse(field.body.map);
    const { attacker, defender } = map.zones;
    // Close enough to meet within a minute.
    expect(Math.hypot(attacker.x - defender.x, attacker.y - defender.y)).toBeLessThan(17_000);
    expect((await other.call<{ map: unknown }>("GET", "/field/first")).body.map).toEqual(field.body.map);
    expect(await nowhere.call("GET", "/field/first")).toMatchObject({
      code: 409,
      body: { error: "location_required" },
    });
  });

  it("forgets after a few days where a battle was, but not how it ended", async () => {
    const at = spot();
    const lair = await lairAt(at);
    const { id, call } = await player(at);
    const { battle } = (await call<{ battle: FieldBattleReply }>("POST", `/field/lairs/${lair}`, { squads: strong }))
      .body;
    const over = await end(id, battle.id, "attacker");
    const { name } = over.plan?.defender ?? { name: "" };
    // A note lies on a locked screen: it says whom the army fought, not on which street.
    const { rows: notes } = await db.pool.query("SELECT title FROM notes WHERE player_id = $1", [id]);
    for (const { title } of notes) expect(title).toBe(name);

    const later = (days: number) => forgetPlaces(db.pool, Date.now() + (loadMemory().placeDays + days) * 24 * HOUR);
    const list = async () => (await call<{ battles: FieldBattleReply[] }>("GET", "/field/battles")).body.battles;
    await later(-1);
    expect((await call("GET", `/field/battles/${battle.id}/stage`)).code).toBe(200);
    expect(await list()).toMatchObject([{ id: battle.id, name: `${name}, Головна вулиця` }]);

    await later(1);
    const { rows } = await db.pool.query<FieldBattleRow>("SELECT * FROM field_battles WHERE id = $1", [battle.id]);
    const left = rows[0] as FieldBattleRow;
    expect(left).toMatchObject({ target: null, place_id: null, status: "finished", winner: "attacker" });
    expect(left.result).toEqual(over.result);
    for (const word of [lair, "Головна", "Дослідне", over.place_id]) expect(JSON.stringify(left)).not.toContain(word);
    expect((await db.pool.query("SELECT 1 FROM field_places WHERE id = $1", [over.place_id])).rowCount).toBe(0);
    for (const page of ["", "/stage"]) {
      expect(await call("GET", `/field/battles/${battle.id}${page}`)).toMatchObject({
        code: 410,
        body: { error: "forgotten" },
      });
    }
    expect(await list()).toEqual([]);
  });
});
