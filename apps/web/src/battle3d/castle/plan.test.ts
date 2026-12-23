import { castleGround, type FortView, readyFort } from "@atlas/battle/field";
import { type FortPiece, fieldMapSchema, fortRulesSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import mapJson from "../../../../../content/battle/fields/basiv-kut.json";
import rulesJson from "../../../../../content/battle/fort.json";
import { anyAt, groundOf, put, sameFort, spotAt } from "./plan";

const rules = fortRulesSchema.parse(rulesJson);
const map = fieldMapSchema.parse(mapJson);
const at = { x: map.size / 2, y: map.size / 2 };
const yard = castleGround(map, at, rules);
if (!yard) throw new Error("no ground");
const fort = {
  map: { ...map, zones: yard.zones },
  castle: yard.castle,
  townHall: 1,
} as FortView;
const ground = groundOf(fort);
const ready = readyFort(ground, yard.castle, yard.zones.attacker, rules, 1);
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

  it("knows two plans of one fort", () => {
    expect(sameFort(ready, [...ready].reverse())).toBe(true);
    expect(sameFort(ready, ready.slice(1))).toBe(false);
  });
});
