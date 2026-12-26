import { readFileSync } from "node:fs";
import {
  type FieldMap,
  type FortPiece,
  type FortRules,
  fieldMapSchema,
  fieldRulesSchema,
  fortRulesSchema,
  troopListSchema,
} from "@atlas/shared";
import { describe, expect, it } from "vitest";
import {
  castleGround,
  drillScenario,
  fortOnField,
  fortProblem,
  fortWorth,
  militiaOf,
  nightScenario,
  pieceKey,
  pieceOnField,
  pieceProblem,
  readyFort,
  redrawFort,
  repairPrice,
  walledIn,
} from "./fort";
import { type FieldGrid, prepareField } from "./grid";
import { distance } from "./math";
import { scenarioMap, startScenario } from "./scenario";
import { playAlone, playField, rehearse } from "./watch";

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}`, import.meta.url), "utf8"));
const rules: FortRules = fortRulesSchema.parse(read("fort.json"));
const half = rules.cells / 2;

/** An empty field with whatever the test puts on it. */
const plain = (more: Partial<FieldMap> = {}): FieldMap =>
  fieldMapSchema.parse({
    ...read("fields/basiv-kut.json"),
    buildings: [],
    water: [],
    parks: [],
    squares: [],
    streets: [],
    bridges: [],
    trees: [],
    ...more,
  });
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];

const stand = (map: FieldMap, at = { x: map.size / 2, y: map.size / 2 }) => {
  const ground = castleGround(map, at, rules);
  if (!ground) throw new Error("no ground");
  const grid: FieldGrid = prepareField(scenarioMap(map, ground));
  return { ...ground, grid };
};

describe("a fort around the player's castle", () => {
  it("finds a yard for the keep and leaves real houses alone", () => {
    const map = fieldMapSchema.parse(read("fields/basiv-kut.json"));
    const { castle, zones, grid } = stand(map);
    expect(scenarioMap(map, { castle, zones }).buildings).toHaveLength(map.buildings.length + 1);
    // The attackers line up beyond the widest wall.
    expect(distance(zones.attacker, castle)).toBeGreaterThan(half * rules.step);
    expect(grid.map.zones).toEqual(zones);
  });

  it("has no place where houses leave no yard", () => {
    const { size } = plain();
    const rows = Array.from({ length: Math.floor(size / 1200) }, (_, i) => i * 1200);
    const packed = rows.flatMap((x) =>
      rows.map((y) => ({ outline: box(x, y, 1000, 1000), height: 90, kind: "house" })),
    );
    expect(
      castleGround(plain({ buildings: packed as FieldMap["buildings"] }), { x: size / 2, y: size / 2 }, rules),
    ).toBe(null);
  });

  it.each([1, 2, 3, 9])("offers a fort that may be built at town-hall level %i", (level) => {
    for (const map of [plain(), fieldMapSchema.parse(read("fields/basiv-kut.json"))]) {
      const { castle, zones, grid } = stand(map);
      const fort = readyFort(grid, castle, zones.attacker, rules, level);
      expect(fortProblem(grid, fort, castle, rules, level)).toBe(null);
      expect(fort.some((p) => p.kind === "gate")).toBe(true);
      expect(new Set(fort.map(pieceKey)).size).toBe(fort.length);
      // The first gate looks at the enemy.
      const gate = pieceOnField(fort.find((p) => p.kind === "gate") as FortPiece, castle, rules).a;
      expect(distance(gate, zones.attacker)).toBeLessThan(distance(castle, zones.attacker));
    }
  });

  it("does not build on water, in houses, in the keep or outside the yard", () => {
    const { size } = plain();
    const middle = size / 2;
    const map = plain({
      buildings: [{ outline: box(middle + 3100, middle - 900, 800, 1800), height: 90, kind: "house" }],
      water: [box(middle - 6000, middle - 6000, 2000, 2000)],
    });
    const { castle, grid } = stand(map);
    const at = (kind: FortPiece["kind"], x: number, y: number, dir?: "h" | "v") =>
      pieceProblem(grid, { kind, x, y, ...(dir ? { dir } : {}) }, castle, rules);
    expect(castle).toMatchObject({ x: middle, y: middle });
    expect(at("archer-tower", half + 3, half - 1)).toBe("house");
    expect(at("trap", 0, 0)).toBe("water");
    expect(at("cannon", half, half)).toBe("keep");
    expect(at("fence", rules.cells, 0, "h")).toBe("outside");
    expect(at("fence", rules.cells, 0, "v")).toBe(null);
    expect(at("fence", 2, 8)).toBe("shape");
    expect(at("trap", 2, 8, "h")).toBe("shape");
    expect(at("fence", 2, 8, "h")).toBe(null);
  });

  it("keeps to the limits and puts one thing in one place", () => {
    const { castle, grid } = stand(plain());
    const tower = (x: number): FortPiece => ({ kind: "archer-tower", x, y: 1 });
    expect(fortProblem(grid, [tower(1), tower(2)], castle, rules, 1)).toBe(null);
    expect(fortProblem(grid, [tower(1), tower(2), tower(3)], castle, rules, 1)?.problem).toBe("too-many");
    expect(fortProblem(grid, [tower(1), { kind: "trap", x: 1, y: 1 }], castle, rules, 1)?.problem).toBe("taken");
    const fence: FortPiece = { kind: "fence", x: 1, y: 1, dir: "h" };
    expect(fortProblem(grid, [tower(1), fence, { ...fence, dir: "v" }], castle, rules, 1)).toBe(null);
    expect(fortProblem(grid, [fence, { ...fence, kind: "gate" }], castle, rules, 1)?.problem).toBe("taken");
  });

  it("does not bring broken pieces to the field", () => {
    const { castle } = stand(plain());
    const pieces: FortPiece[] = [
      { kind: "archer-tower", x: 1, y: 1 },
      { kind: "fence", x: 2, y: 1, dir: "h", broken: true },
    ];
    const field = fortOnField(pieces, castle, rules);
    expect(field.map((s) => s.kind)).toEqual(["archer-tower"]);
    expect(field[0]?.a).toEqual({
      x: castle.x + (1 - half) * rules.step + rules.step / 2,
      y: castle.y + (1 - half) * rules.step + rules.step / 2,
    });
  });
});

const tower = (x: number, y: number): FortPiece => ({ kind: "archer-tower", x, y });

describe("the bill for a fort", () => {
  const { cost, refundShare } = rules;
  const price = cost["archer-tower"].gold as number;

  it("asks nothing for moving a piece, the price for a new one, and gives a part back", () => {
    const old = [tower(1, 1), tower(2, 2)];
    expect(redrawFort(old, [tower(3, 3), tower(2, 2)], rules).pay).toEqual({});
    expect(redrawFort(old, [...old, tower(4, 4)], rules).pay.gold).toBe(-price);
    expect(redrawFort(old, [tower(1, 1)], rules).pay.gold).toBe(Math.floor((price * refundShare) / 100));
  });

  it("keeps broken pieces broken wherever they go, and pays nothing for rubble", () => {
    const old: FortPiece[] = [{ ...tower(1, 1), broken: true }, tower(2, 2)];
    const moved = redrawFort(old, [tower(5, 5), tower(2, 2)], rules);
    expect(moved.pieces.filter((p) => p.broken)).toHaveLength(1);
    const less = redrawFort(old, [tower(2, 2)], rules);
    expect(less.pieces).toEqual([tower(2, 2)]);
    expect(less.pay).toEqual({});
    expect(redrawFort(old, old, rules).pieces.find((p) => p.broken)).toMatchObject({ x: 1, y: 1 });
  });

  it("asks a share of the price for mending and gives everything back for what stands", () => {
    const pieces: FortPiece[] = [{ ...tower(1, 1), broken: true }, tower(2, 2), { ...tower(3, 3), broken: true }];
    expect(repairPrice(pieces, rules).gold).toBe(Math.ceil((2 * price * rules.repairShare) / 100));
    expect(fortWorth(pieces, rules)).toEqual(cost["archer-tower"]);
    expect(repairPrice([tower(2, 2)], rules)).toEqual({});
  });
});

describe("a ring around the keep", () => {
  const ring = (from: number, to: number): FortPiece[] =>
    Array.from({ length: to - from }, (_, i) => from + i).flatMap((i) => [
      { kind: "fence", x: i, y: from, dir: "h" } as const,
      { kind: "fence", x: i, y: to, dir: "h" } as const,
      { kind: "fence", x: from, y: i, dir: "v" } as const,
      { kind: "fence", x: to, y: i, dir: "v" } as const,
    ]);
  const closed = ring(half - 2, half + 2);
  const holds = (map: FieldMap, pieces: readonly FortPiece[]) => {
    const { castle, zones, grid } = stand(map);
    return walledIn(grid, pieces, castle, zones.attacker, rules);
  };

  /** The ring with one piece changed; without a change that piece is gone. */
  const but = (i: number, change?: Partial<FortPiece>) =>
    closed.flatMap((p, at) => (at !== i ? [p] : change ? [{ ...p, ...change }] : []));

  it("keeps the enemy out only without a single gap", () => {
    expect(holds(plain(), closed)).toBe(true);
    expect(holds(plain(), [])).toBe(false);
    for (const i of [0, 5, closed.length - 1]) {
      expect(holds(plain(), but(i))).toBe(false);
      expect(holds(plain(), but(i, { broken: true }))).toBe(false);
    }
    // A gate is a wall for those who are not let in, water is only slow to cross.
    expect(holds(plain(), but(3, { kind: "gate" }))).toBe(true);
    expect(holds(plain(), but(3, { kind: "moat" }))).toBe(false);
  });

  it("leans on a real house", () => {
    const map = plain();
    const { castle } = stand(map);
    const at = (n: number, middle: number) => middle + (n - half) * rules.step;
    // A house stands across the line of the southern wall, a little wider than one piece.
    const outline = box(at(half, castle.x) - 300, at(half + 2, castle.y) - 400, rules.step + 600, 800);
    const house = { ...read("fields/basiv-kut.json").buildings[0], outline };
    const open = closed.filter((p) => !(p.dir === "h" && p.y === half + 2 && p.x === half));
    expect(holds(map, open)).toBe(false);
    expect(holds(plain({ buildings: [house] }), open)).toBe(true);
  });
});

describe("a drill at one's own walls", () => {
  it("is a battle that can be played to its end", () => {
    const map = fieldMapSchema.parse(read("fields/basiv-kut.json"));
    const troops = Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t]));
    const { castle, zones, grid } = stand(map);
    const garrison = [{ troop: "kozak", count: 40 }];
    const band = { id: "b1", name: "Кожна п'ята", rank: 1, scars: 0, traits: [], drill: { power: 3 } };
    const scenario = drillScenario(
      {
        mapId: map.id,
        owner: "Проба",
        nation: "volnytsia",
        townHall: 1,
        castle,
        zones,
        pieces: readyFort(grid, castle, zones.attacker, rules, 1),
        garrison,
        bands: [{ troop: "kozak", count: 60, band }],
        militia: militiaOf("volnytsia", 1, rules, troops),
        doctrine: "defensive",
      },
      1,
      { name: "Орда", doctrine: "aggressive", squads: [{ troop: "chort" }, { troop: "wolf" }, { troop: "pes" }] },
      rules,
      troops,
    );
    const context = { rules: fieldRulesSchema.parse(read("field.json")), troops };
    const { battle, grid: ground } = startScenario(map, scenario, context, "drill", 5);
    const own = battle.squads.filter((s) => s.side === "defender");
    expect(own.filter((s) => s.temporary)).toHaveLength(own.length - garrison.length - 1);
    // The largest crowd is led by the castellan, but a squad with a name keeps it.
    const [led, ...more] = own.filter((s) => s.hero?.id === "castellan");
    expect([led?.band, more.length]).toEqual([undefined, 0]);
    expect(own.find((s) => s.band)).toMatchObject({ name: "Кожна п'ята", hero: null, temporary: false });
    expect(battle.siege).toBe(true);
    playField(battle, ground, context, 400, ["attacker", "defender"]);
    expect(battle.phase).toBe("over");
    // Step by step it is the same battle: the watchman of the page and that of the server agree.
    const steps = playAlone(map, scenario, context, "drill", 5);
    let step = steps.next();
    while (!step.done) step = steps.next();
    expect(step.value).toEqual(battle);
    // What the fort has done is written down, piece by piece.
    const work = battle.structures.reduce((sum, t) => sum + (t.work ?? 0), 0);
    expect(work).toBeGreaterThan(0);
    expect(battle.structures.every((t) => Number.isInteger(t.work ?? 0) && (t.work ?? 0) >= 0)).toBe(true);
  });

  it("is rehearsed by the watchman, who gives up early when asked to be sure", () => {
    const map = fieldMapSchema.parse(read("fields/basiv-kut.json"));
    const troops = Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t]));
    const context = { rules: fieldRulesSchema.parse(read("field.json")), troops };
    const { castle, zones } = stand(map);
    const night = (count: number) =>
      nightScenario(
        {
          mapId: map.id,
          owner: "Проба",
          nation: "volnytsia",
          townHall: 1,
          castle,
          zones,
          pieces: [],
          garrison: [],
          militia: militiaOf("volnytsia", 1, rules, troops),
          doctrine: "defensive",
        },
        { name: "Орда", doctrine: "aggressive", squads: Array.from({ length: count }, () => ({ troop: "vepr" })) },
        "quick",
        rules,
      );
    const run = (work: Generator<undefined, number, undefined>) => {
      let [step, steps] = [work.next(), 1];
      while (!step.done) [step, steps] = [work.next(), steps + 1];
      return { held: step.value, steps };
    };
    expect(run(rehearse(map, night(1), context, 3)).held).toBe(3);
    const [patient, sure] = [run(rehearse(map, night(9), context, 3)), run(rehearse(map, night(9), context, 3, 1))];
    expect([patient.held, sure.held]).toEqual([0, 0]);
    expect(sure.steps).toBeLessThan(patient.steps);
  });
});
