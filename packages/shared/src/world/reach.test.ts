import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cellOf, cellSteps } from "../geo/cells";
import { offsetMeters } from "../geo/geo";
import { createRng } from "../random/rng";
import { handfulMark, handfulOf, handfulRulesSchema } from "./handfuls";
import { worldObjectsConfigSchema } from "./objects";
import { reachSchema } from "./reach";

const world = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../content/world");
const read = (name: string): unknown => JSON.parse(readFileSync(resolve(world, name), "utf8"));
const reach = reachSchema.parse(read("reach.json"));
const handfuls = handfulRulesSchema.parse(read("handfuls.json"));
const { objects } = worldObjectsConfigSchema.parse(read("objects.json"));

describe("the circle of a player", () => {
  it("is never wider than what the server lets in", () => {
    // Corners of the country, and a city abroad where cells are smaller.
    const cities = [
      { lat: 48.62, lng: 22.29 },
      { lat: 51.5, lng: 31.3 },
      { lat: 49.99, lng: 36.23 },
      { lat: 44.95, lng: 34.1 },
      { lat: 52.52, lng: 13.4 },
    ];
    const rng = createRng(7);
    for (const city of cities)
      for (let i = 0; i < 1500; i++) {
        const here = offsetMeters(city, rng.int(0, 900), rng.int(0, 359));
        const edge = offsetMeters(here, reach.metres, rng.int(0, 359));
        expect(cellSteps(cellOf(here), cellOf(edge))).toBeLessThanOrEqual(reach.cellSteps);
      }
  });
});

describe("a handful from a mill", () => {
  it("is a few hours of its work, never nothing, and there is none in a chest or a lair", () => {
    const from = (kind: string, level = 1) => handfulOf({ id: "x", kind, level }, objects, handfuls);
    expect(from("sawmill")).toEqual({ wood: 6 });
    expect(from("sawmill", 3)).toEqual({ wood: 18 });
    expect(from("fair")).toEqual({ gold: 45 });
    expect(from("crystal-cave")).toEqual({ crystal: 1 });
    expect(from("chest")).toBeNull();
    expect(from("lair")).toBeNull();
  });

  it("leaves a mark that does not tell the place: many places have the same one", () => {
    const marks = Array.from({ length: 20_000 }, (_, i) => handfulMark("player", `place-${i}`));
    const same = marks.filter((m) => m === marks[0]).length;
    expect(same).toBeGreaterThan(5);
    // And few enough of them for two mills on one walk to be told apart.
    expect(new Set(marks).size).toBeGreaterThan(900);
  });
});
