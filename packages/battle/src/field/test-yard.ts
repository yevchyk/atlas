import { readFileSync } from "node:fs";
import {
  type FieldMap,
  type FortPiece,
  fieldMapSchema,
  fieldRulesSchema,
  fortRulesSchema,
  troopListSchema,
} from "@atlas/shared";
import { castleGround } from "./fort";
import { type FieldGrid, prepareField } from "./grid";
import { scenarioMap } from "./scenario";
import type { FieldContext } from "./types";

/** A castle on an empty field or on the streets of a city, for the tests of walls. */

export const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../../content/battle/${path}`, import.meta.url), "utf8"));
export const rules = fortRulesSchema.parse(read("fort.json"));
export const context: FieldContext = {
  rules: fieldRulesSchema.parse(read("field.json")),
  troops: Object.fromEntries(troopListSchema.parse(read("troops.json")).map((t) => [t.id, t])),
};
/** The keep stands in the middle of the plan. */
export const half = rules.cells / 2;

export const cityMap = (): FieldMap => fieldMapSchema.parse(read("fields/basiv-kut.json"));

/** An empty field with whatever the test puts on it. */
export const plain = (more: Partial<FieldMap> = {}): FieldMap =>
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
export const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
export const house = (x: number, y: number, w: number, h: number): FieldMap["buildings"][number] => ({
  ...read("fields/basiv-kut.json").buildings[0],
  outline: box(x, y, w, h),
});

export const stand = (map: FieldMap, at = { x: map.size / 2, y: map.size / 2 }) => {
  const ground = castleGround(map, at, rules);
  if (!ground) throw new Error("no ground");
  const grid: FieldGrid = prepareField(scenarioMap(map, ground));
  return { ...ground, grid };
};

/** Four walls of fence along the lines `from` and `to`. */
export const ring = (from: number, to: number): FortPiece[] =>
  Array.from({ length: to - from }, (_, i) => from + i).flatMap((i) => [
    { kind: "fence", x: i, y: from, dir: "h" } as const,
    { kind: "fence", x: i, y: to, dir: "h" } as const,
    { kind: "fence", x: from, y: i, dir: "v" } as const,
    { kind: "fence", x: to, y: i, dir: "v" } as const,
  ]);
