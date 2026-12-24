import { readFileSync } from "node:fs";
import { fieldMapSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { ambush } from "./ambush";
import { cellAt, prepareField, solid } from "./grid";
import { distance } from "./math";

const mapOf = (id: string) =>
  fieldMapSchema.parse(
    JSON.parse(readFileSync(new URL(`../../../../content/battle/fields/${id}.json`, import.meta.url), "utf8")),
  );
const squads = Array.from({ length: 6 }, () => ({ troop: "wolf", count: 20 }));

describe("an ambush", () => {
  it("hides every second squad at the sides of the road, on open ground", () => {
    for (const id of ["basiv-kut", "rynok"]) {
      const map = mapOf(id);
      const grid = prepareField(map);
      const set = ambush(map, squads);
      expect(ambush(map, squads)).toEqual(set);
      const hidden = set.flatMap((s) => (s.at ? [s.at] : []));
      expect(set.filter((_, i) => i % 2 === 0).every((s) => !s.at)).toBe(true);
      expect(hidden.length, id).toBeGreaterThanOrEqual(2);
      for (const at of hidden) {
        expect(solid(grid, cellAt(grid, at))).toBe(false);
        expect(distance(at, map.zones.attacker)).toBeGreaterThanOrEqual(5000);
      }
      const [a, b] = hidden as [(typeof hidden)[number], (typeof hidden)[number]];
      expect(distance(a, b)).toBeGreaterThan(3000);
    }
  });
});
