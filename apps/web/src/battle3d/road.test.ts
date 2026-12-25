import { prepareField } from "@atlas/battle/field";
import type { FieldMap } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { Roads } from "./road";

/** A river from north to south with one bridge in the north. */
const river: FieldMap = {
  id: "river",
  name: "Річка",
  city: "Ніде",
  size: 32000,
  credit: "test",
  buildings: [],
  water: [[15000, 0, 17000, 0, 17000, 32000, 15000, 32000]],
  parks: [],
  squares: [],
  streets: [],
  bridges: [{ line: [14400, 6000, 17600, 6000], width: 800 }],
  trees: [],
  zones: {
    attacker: { x: 8000, y: 16000, w: 3000, h: 12000, facing: 4 },
    defender: { x: 24000, y: 16000, w: 3000, h: 12000, facing: 12 },
  },
};
const squad = { id: "a1", x: 8000, y: 12000, way: [] };

describe("the road of a squad", () => {
  const roads = new Roads(prepareField(river));

  it("is a straight line when nothing stands in between", () => {
    expect(roads.to(squad, { x: 12000, y: 20000 })).toEqual([]);
  });

  it("goes over the bridge and not through the water", () => {
    const road = roads.to(squad, { x: 24000, y: 12000 });
    expect(road.length).toBeGreaterThan(0);
    expect(road.some((p) => p.x > 14000 && p.x < 18000 && Math.abs(p.y - 6000) < 500)).toBe(true);
    // The same road is not looked for twice.
    expect(roads.to({ ...squad, x: 8050 }, { x: 24050, y: 12000 })).toBe(road);
  });

  it("is what the engine says once it has spoken", () => {
    const way = [
      { x: 16000, y: 6000 },
      { x: 23000, y: 12000 },
    ];
    expect(roads.to({ ...squad, way }, { x: 24000, y: 12000 })).toEqual([way[0]]);
  });
});
