import { randomUUID } from "node:crypto";
import type { FieldBattle, SentSquads } from "@atlas/battle/field";
import type { BandView } from "@atlas/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession, SESSION_COOKIE } from "../auth/sessions";
import { loadConfig } from "../config";
import { loadFieldContent } from "../field/content";
import {
  beginFieldBattle,
  type FieldBattleRow,
  leaveFieldBattle,
  refreshFieldBattle,
  setFieldAuto,
  stageReply,
} from "../field/service";
import { startFieldBattle } from "../field/start";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../test/db";
import { chooseNation, getArmy } from "./service";

const HOURS = 3_600_000;

describe.skipIf(!hasTestDatabase)("squads with a name", () => {
  let db: TestDatabase;
  let count = 0;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });

  const player = async () => {
    count += 1;
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ($1) RETURNING id", [
      `Отаман ${count}`,
    ]);
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, "volnytsia");
    return id;
  };
  const start = (id: string, squads: SentSquads) =>
    startFieldBattle(db.pool, async () => null, id, {
      scenario: "rynok-streets",
      army: "own",
      format: "quick",
      squads,
    });
  const band = async (player: string, more: Partial<BandView> = {}) => {
    const b = {
      id: randomUUID(),
      troop: "kozak",
      name: "Гірка сіль",
      count: 30,
      battles: 3,
      traits: ["bridge"],
      ...more,
    };
    await db.pool.query(
      "INSERT INTO army_bands (id, player_id, troop, name, fighters, battles, traits) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [b.id, player, b.troop, b.name, b.count, b.battles, JSON.stringify(b.traits)],
    );
    return b.id;
  };
  /** The first battles forgive more than the rest: this player has them behind. */
  const seasoned = async () => {
    const id = await player();
    await db.pool.query(
      `INSERT INTO field_battles (id, player_id, kind, scenario, side, army, sent, state, status, winner)
       SELECT gen_random_uuid(), $1, 'scenario', 'rynok-streets', 'attacker', 'own', '{}', '{}', 'finished', 'defender'
       FROM generate_series(1, $2)`,
      [id, loadFieldContent().campaign.novice.battles],
    );
    return id;
  };
  /** Changes the field as if it had gone that way, then gives the battle up. */
  const endAs = async (player: string, battle: FieldBattleRow, change: (state: FieldBattle) => void) => {
    const row = await beginFieldBattle(db.pool, player, battle.id, { doctrine: "defensive", places: [] });
    change(row.state);
    await db.pool.query("UPDATE field_battles SET state = $2 WHERE id = $1", [row.id, JSON.stringify(row.state)]);
    return leaveFieldBattle(db.pool, player, battle.id);
  };

  it("come out of a battle: the best squad gets a name, and nobody is counted twice", async () => {
    const id = await player();
    const before = (await getArmy(db.pool, id)).army;
    const now = Date.now();
    const battle = await start(id, [
      { troop: "kozak", count: 40 },
      { troop: "strilets", count: 36 },
      { troop: "vershnyk", count: 20 },
    ]);
    await beginFieldBattle(db.pool, id, battle.id, { doctrine: "aggressive", places: [] }, now);
    await setFieldAuto(db.pool, id, battle.id, true, now);
    const done = await endAs(id, battle, (state) => {
      const shooters = state.squads.find((s) => s.troop === "strilets" && s.side === "attacker");
      if (!shooters?.deeds) throw new Error("no shooters");
      shooters.kills = 50;
      shooters.deeds.shot = 50;
    });
    const { army, bands } = await getArmy(db.pool, id);
    expect(bands).toHaveLength(1);
    const [named] = bands as [BandView];
    expect(named).toMatchObject({ troop: "strilets", battles: 1, kills: 50, traits: ["sharp"], battleId: null });
    expect(done.result?.bands).toEqual([{ what: "named", name: named.name, troop: "strilets", traits: ["sharp"] }]);
    const all: Record<string, number> = { ...army, strilets: (army.strilets ?? 0) + named.count };
    for (const [troop, n] of Object.entries(before)) {
      expect(all[troop], troop).toBe(n - (done.result?.lost[troop] ?? 0));
    }
  });

  it("go to a battle with recruits, and to one battle at a time", async () => {
    const id = await seasoned();
    const veterans = await band(id);
    const squads: SentSquads = [
      { troop: "kozak", count: 40, band: veterans },
      { troop: "vershnyk", count: 20 },
    ];
    const battle = await start(id, squads);
    const away = await getArmy(db.pool, id);
    // Ten recruits join the thirty.
    expect(away.army.kozak).toBe(70);
    expect(away.away).toEqual({ kozak: 10, vershnyk: 20 });
    expect(away.bands[0]).toMatchObject({ count: 30, battleId: battle.id });
    const squad = battle.state.squads.find((s) => s.band);
    expect(squad).toMatchObject({ name: "Гірка сіль", band: { rank: 1, drill: { power: 3, defense: 2 } } });
    await expect(
      start(id, [
        { troop: "kozak", count: 40, band: veterans },
        { troop: "kozak", count: 30 },
      ]),
    ).rejects.toMatchObject({ code: "band_away" });

    const done = await endAs(id, battle, (state) => {
      const own = state.squads.find((s) => s.band);
      if (!own) throw new Error("no band");
      own.hp = own.maxHp / 2;
      own.kills = 4;
    });
    const home = await getArmy(db.pool, id);
    expect(home.army.kozak).toBe(70);
    expect(home.bands.find((b) => b.id === veterans)).toMatchObject({
      count: 30,
      battles: 4,
      scars: 1,
      battleId: null,
    });
    expect(done.result?.bands).toContainEqual({
      what: "wiser",
      name: "Гірка сіль",
      troop: "kozak",
      traits: [],
      scar: true,
    });
  });

  it("lose fewer people in the first battles of a player", async () => {
    const id = await player();
    expect((await getArmy(db.pool, id)).next).toEqual({ returnShare: 90, foeShare: 80, novice: 3 });
    const battle = await start(id, [
      { troop: "kozak", count: 40 },
      { troop: "vershnyk", count: 20 },
    ]);
    const done = await endAs(id, battle, (state) => {
      for (const s of state.squads) if (s.troop === "kozak") Object.assign(s, { hp: 0, status: "dead" });
    });
    expect(done.result?.lost).toMatchObject({ kozak: 4 });
    expect((await getArmy(db.pool, id)).next.novice).toBe(2);
    // The scenario is about cossacks, whoever comes is called by their own name.
    const { stage } = await stageReply(db.pool, id, battle.id);
    expect(stage.attacker.name).toBe("Вольниця");
    expect(stage.about).toContain("Ворог");
  });

  it("never meet their own nation on a ready field", async () => {
    const { rows } = await db.pool.query<{ id: string }>("INSERT INTO players (name) VALUES ('Ладомира') RETURNING id");
    const id = rows[0]?.id as string;
    await chooseNation(db.pool, id, "kniazivstvo");
    const { army } = await getArmy(db.pool, id);
    const squads = Object.entries(army).map(([troop, n]) => ({ troop, count: Math.min(n ?? 0, 12) }));
    const battle = await startFieldBattle(db.pool, async () => null, id, {
      scenario: "basiv-kut-meadow",
      army: "own",
      format: "quick",
      squads: squads.slice(0, 3),
    });
    const { stage } = await stageReply(db.pool, id, battle.id);
    expect([stage.attacker.name, stage.defender.name]).toEqual(["Князівство", "Вольниця"]);
    const against = battle.state.squads.filter((s) => s.side === "defender").map((s) => s.troop);
    expect(against).toContain("kozak");
    expect(against).not.toContain("druzhynnyk");
  });

  it("are gone for good with their last fighter; only the healed come home, without a name", async () => {
    const id = await seasoned();
    const veterans = await band(id);
    const battle = await start(id, [
      { troop: "kozak", count: 30, band: veterans },
      { troop: "vershnyk", count: 20 },
    ]);
    const done = await endAs(id, battle, (state) => {
      for (const s of state.squads) if (s.band) Object.assign(s, { hp: 0, status: "dead" });
    });
    expect(done.result?.bands).toContainEqual({ what: "fallen", name: "Гірка сіль", troop: "kozak", traits: [] });
    const { army, bands, fallen } = await getArmy(db.pool, id);
    expect(army.kozak).toBe(95);
    expect(bands.some((b) => b.id === veterans)).toBe(false);
    expect(fallen).toMatchObject([{ id: veterans, name: "Гірка сіль", battles: 3 }]);
    await expect(
      start(id, [
        { troop: "kozak", count: 40, band: veterans },
        { troop: "kozak", count: 30 },
      ]),
    ).rejects.toMatchObject({ code: "band_away" });
  });

  it("belong to one player, and are what they are", async () => {
    const [id, other] = [await player(), await player()];
    const theirs = await band(other);
    const mine = await band(id);
    const with1 = (b: SentSquads[number]) => start(id, [b, { troop: "vershnyk", count: 20 }]);
    await expect(with1({ troop: "kozak", count: 30, band: theirs })).rejects.toMatchObject({ code: "band_away" });
    await expect(with1({ troop: "strilets", count: 30, band: mine })).rejects.toMatchObject({ code: "band_away" });
    // Nobody can be left behind in secret.
    await expect(with1({ troop: "kozak", count: 12, band: mine })).rejects.toMatchObject({ code: "band_away" });
    await expect(
      start(id, [
        { troop: "kozak", count: 30, band: mine },
        { troop: "kozak", count: 30, band: mine },
      ]),
    ).rejects.toMatchObject({ code: "band_away" });
    // A refusal changes nothing.
    expect((await getArmy(db.pool, id)).bands[0]).toMatchObject({ battleId: null });
  });

  it("are no more than the game allows", async () => {
    const id = await player();
    const { most } = loadFieldContent().veterans;
    for (let i = 0; i < most; i++) await band(id, { name: `Загін ${i}` });
    const battle = await start(id, [
      // Nameless kozaks have filled up the squads with names.
      { troop: "strilets", count: 36 },
      { troop: "vershnyk", count: 20 },
    ]);
    const done = await endAs(id, battle, (state) => {
      for (const s of state.squads) s.kills = 20;
    });
    expect(done.result?.bands).toBeUndefined();
    expect((await getArmy(db.pool, id)).bands).toHaveLength(most);
  });

  it("break up at home, never in a battle", async () => {
    const app = buildApp({ config: loadConfig({}), pool: db.pool });
    await app.ready();
    const id = await player();
    const cookies = { [SESSION_COOKIE]: await createSession(db.pool, id) };
    const veterans = await band(id);
    const drop = () => app.inject({ method: "DELETE", url: `/army/bands/${veterans}`, cookies });
    const now = Date.now();
    const battle = await start(id, [
      { troop: "kozak", count: 30, band: veterans },
      { troop: "vershnyk", count: 20 },
    ]);
    expect((await drop()).statusCode).toBe(404);
    await beginFieldBattle(db.pool, id, battle.id, { doctrine: "defensive", places: [] }, now);
    await refreshFieldBattle(db.pool, battle.id, now + 24 * HOURS);
    const { army, bands } = await getArmy(db.pool, id);
    const left = bands.find((b) => b.id === veterans);
    const reply = await drop();
    expect(reply.statusCode).toBe(left ? 200 : 404);
    if (left) expect(reply.json().army.kozak).toBe((army.kozak ?? 0) + left.count);
    expect((await app.inject({ method: "DELETE", url: `/army/bands/${veterans}` })).statusCode).toBe(401);
    await app.close();
  });
});
