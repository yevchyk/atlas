import { castleGround, type FortView, readyFort, walkersFrom } from "@atlas/battle/field";
import { type FortPiece, fieldMapSchema, fortRulesSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import mapJson from "../../../../../content/battle/fields/basiv-kut.json";
import rulesJson from "../../../../../content/battle/fort.json";
import { affordable, anyAt, gapsOf, groundOf, jointsOf, put, sameFort, spotAt, strokeOf, whyNot } from "./plan";

const rules = fortRulesSchema.parse(rulesJson);
const map = fieldMapSchema.parse(mapJson);
const at = { x: map.size / 2, y: map.size / 2 };
const yard = castleGround(map, at, rules);
if (!yard) throw new Error("no ground");
const fort = {
  map: { ...map, zones: yard.zones },
  castle: yard.castle,
  masonry: 1,
} as FortView;
const ground = groundOf(fort);
const ready = readyFort(ground, yard.castle, walkersFrom(yard), rules, 1);
const place = { ground, fort, rules };

describe("drawing a fort with a finger", () => {
  it("takes the nearest line for a wall and the square for a tower", () => {
    expect(spotAt("fence", { x: 3.5, y: 2.1 }, rules)).toEqual({ kind: "fence", x: 3, y: 2, dir: "h" });
    expect(spotAt("gate", { x: 2.9, y: 5.4 }, rules)).toEqual({ kind: "gate", x: 3, y: 5, dir: "v" });
    expect(spotAt("cannon", { x: 3.9, y: 5.4 }, rules)).toEqual({ kind: "cannon", x: 3, y: 5 });
    expect(spotAt("fence", { x: 11.6, y: 12.3 }, rules)).toEqual({ kind: "fence", x: 11, y: 12, dir: "h" });
    expect(spotAt("trap", { x: 14, y: 3 }, rules)).toBe(null);
  });

  it("does not guess at a crossing while the finger moves", () => {
    expect(spotAt("fence", { x: 3.1, y: 2.05 }, rules, true)).toBe(null);
    expect(spotAt("fence", { x: 3.1, y: 2.05 }, rules)).not.toBe(null);
    expect(spotAt("fence", { x: 3.4, y: 2.05 }, rules, true)).toMatchObject({ dir: "h" });
  });

  const drawn = (path: Array<[number, number]>, kind: "fence" | "trap" = "fence") => {
    const [start, ...rest] = path.map(([x, y]) => ({ x, y }));
    const way = strokeOf(kind, start as { x: number; y: number }, rules);
    const spots = [...rest.flatMap((p) => way.move(p)), ...way.end()];
    return [...new Set(spots.map((s) => [s.x, s.y, s.dir].filter((v) => v !== undefined).join(":")))];
  };

  it("lays a wall the way the finger goes, even between two lines", () => {
    // Through the middle of the squares: the nearest line of every single point would be an upright one.
    expect(
      drawn([
        [2.1, 4.45],
        [3, 4.48],
        [4, 4.52],
        [4.9, 4.45],
      ]),
    ).toEqual(["2:4:h", "3:4:h", "4:4:h"]);
    expect(
      drawn([
        [6.4, 1.2],
        [6.5, 3.8],
      ]),
    ).toEqual(["6:1:v", "6:2:v", "6:3:v"]);
  });

  it("turns a corner together with the finger and skips nothing", () => {
    expect(
      drawn([
        [2.2, 2],
        [4.8, 2.1],
        [5, 4.6],
      ]),
    ).toEqual(["2:2:h", "3:2:h", "4:2:h", "5:2:v", "5:3:v", "5:4:v"]);
    expect(
      drawn(
        [
          [1.5, 1.5],
          [3.5, 1.5],
        ],
        "trap",
      ),
    ).toEqual(["1:1", "2:1", "3:1"]);
  });

  it("takes a touch without a move for one place", () => {
    expect(drawn([[3.5, 2.1]])).toEqual(["3:2:h"]);
    expect(
      drawn([
        [3.5, 2.1],
        [3.6, 2.2],
      ]),
    ).toEqual(["3:2:h"]);
  });

  it("builds as much of a ready fort as there is money for", () => {
    const none = { gold: 0, wood: 0, ore: 0, mercury: 0, sulfur: 0, crystal: 0, gems: 0 };
    expect(affordable([], ready, none, rules)).toEqual([]);
    const some = affordable([], ready, { ...none, gold: 500, wood: 7, ore: 4 }, rules);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThan(ready.length);
    expect(some.filter((p) => p.kind === "archer-tower")).toHaveLength(1);
    // What stands is paid for already.
    expect(affordable(ready, ready, none, rules)).toHaveLength(ready.length);
    const rich = { ...none, gold: 9000, wood: 90, ore: 90 };
    expect(sameFort(affordable([], ready, rich, rules), ready)).toBe(true);
  });

  it("puts a gate in place of a fence and stops at the limit", () => {
    const fence = ready.find((p) => p.kind === "fence") as FortPiece;
    const open = ready.filter((p) => p.kind !== "gate");
    const done = put(open, { ...fence, kind: "gate" }, place);
    if (!("pieces" in done)) throw new Error(done.problem);
    expect(done.pieces).toHaveLength(open.length);
    expect(done.pieces.filter((p) => p.kind === "gate")).toHaveLength(1);
    // Level one has a single gate.
    const other = open.find((p) => p.kind === "fence" && p !== fence) as FortPiece;
    expect(put(done.pieces, { ...other, kind: "gate" }, place)).toEqual({ problem: "too-many" });
    const middle = rules.cells / 2;
    expect(put([], { kind: "archer-tower", x: middle, y: middle }, place)).toEqual({ problem: "keep" });
  });

  it("finds what stands under the finger", () => {
    const pieces: FortPiece[] = [
      { kind: "archer-tower", x: 2, y: 2 },
      { kind: "fence", x: 4, y: 4, dir: "h" },
    ];
    expect(anyAt(pieces, { x: 2.5, y: 2.5 }, rules)?.kind).toBe("archer-tower");
    expect(anyAt(pieces, { x: 4.5, y: 4.1 }, rules)?.kind).toBe("fence");
    expect(anyAt(pieces, { x: 8.5, y: 8.5 }, rules)).toBe(undefined);
  });

  it("tells why a piece cannot stand and which masonry helps", () => {
    expect(whyNot("house", "fence", 1, rules)).toBe("Тут уже стоїть будинок, він і є стіною.");
    expect(whyNot("too-many", "cannon", 1, rules)).toBe("Для цього потрібна Мулярня рівня 2.");
    const [now, next] = [rules.limits[0]?.fence, rules.limits[1]?.fence];
    expect(whyNot("too-many", "fence", 1, rules)).toBe(`Усі ${now} вже стоять. Мулярня рівня 2 дасть ${next}.`);
    expect(whyNot("outside", "fence", 1, rules)).toContain("Мулярня рівня 2");
    expect(whyNot("outside", "fence", 3, rules)).not.toContain("Мулярня");
    expect(whyNot("too-many", "fence", rules.limits.length, rules)).toContain("лопатою");
  });

  it("knows two plans of one fort", () => {
    expect(sameFort(ready, [...ready].reverse())).toBe(true);
    expect(sameFort(ready, ready.slice(1))).toBe(false);
  });
});

describe("the ends of a wall", () => {
  // An open field: whatever the wall leans on, the test puts there.
  const field = (more: Partial<typeof map> = {}) => {
    const open = {
      ...map,
      buildings: [],
      water: [],
      parks: [],
      squares: [],
      streets: [],
      bridges: [],
      trees: [],
      ...more,
    };
    const own = { map: { ...open, zones: yard.zones }, castle: yard.castle, masonry: 1 } as FortView;
    return { ground: groundOf(own), fort: own, rules };
  };
  const line = (x: number, y: number, dir: "h" | "v", n: number): FortPiece[] =>
    Array.from({ length: n }, (_, i) => ({
      kind: "fence",
      x: dir === "h" ? x + i : x,
      y: dir === "v" ? y + i : y,
      dir,
    }));
  const ring = [...line(4, 4, "h", 4), ...line(4, 8, "h", 4), ...line(4, 4, "v", 4), ...line(8, 4, "v", 4)];

  it("knows corners, ends and gates", () => {
    const joints = jointsOf([...line(4, 4, "h", 1), { kind: "gate", x: 5, y: 4, dir: "h" }]);
    expect(joints.map((j) => [j.x, j.y, [...j.ways].join(""), j.gate])).toEqual([
      [4, 4, "e", false],
      [5, 4, "we", true],
      [6, 4, "w", true],
    ]);
    // Water does not stop a wall, and what lies broken is no wall.
    expect(jointsOf([{ kind: "moat", x: 1, y: 1, dir: "h" }])).toEqual([]);
    expect(jointsOf(line(1, 1, "h", 1).map((p) => ({ ...p, broken: true })))).toEqual([]);
  });

  it("finds no gap in a closed ring and one in the middle of a hole", () => {
    expect(gapsOf(ring, field())).toEqual([]);
    const holed = ring.filter((p) => !(p.dir === "h" && p.y === 8 && p.x === 5));
    expect(gapsOf(holed, field())).toEqual([{ x: 5.5, y: 8 }]);
    // Without its corner a ring is open there, not along its walls.
    const cut = ring.filter(
      (p) => !(p.dir === "h" && p.y === 4 && p.x === 7) && !(p.dir === "v" && p.x === 8 && p.y === 4),
    );
    expect(gapsOf(cut, field())).toEqual([{ x: 7.5, y: 4.5 }]);
  });

  it("marks both ends of a lonely wall, but not the one that leans on a house", () => {
    expect(gapsOf(line(3, 3, "h", 3), field())).toEqual([
      { x: 3, y: 3 },
      { x: 6, y: 3 },
    ]);
    const corner = (n: number, at: number) => at + (n - rules.cells / 2) * rules.step;
    const [x, y] = [corner(6, yard.castle.x) + 100, corner(3, yard.castle.y) - 900];
    const house = { outline: [x, y, x + 1800, y, x + 1800, y + 1800, x, y + 1800] };
    const buildings = [{ ...map.buildings[0], ...house }] as typeof map.buildings;
    expect(gapsOf(line(3, 3, "h", 3), field({ buildings }))).toEqual([{ x: 3, y: 3 }]);
  });
});
