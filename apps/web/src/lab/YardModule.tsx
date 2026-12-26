import { castleGround, prepareField, readyFort, scenarioMap, sideOfPiece, walkersFrom } from "@atlas/battle/field";
import { type CastleSide, castleSides, type FieldMap, fortLimits, isWall, type StructureKind } from "@atlas/shared";
import { useEffect, useMemo, useState } from "react";
import { besiegedFrom } from "../battle3d/castle/sides";
import { loadMap, fortRules as rules } from "../battle3d/data";
import { Sides } from "../battle3d/online/CastleSiege";
import "../battle3d/battle3d.css";
import "../battle3d/march.css";
import { InFrame } from "./InFrame";

const places = { city: "Вулиці міста", river: "Річка", bridge: "Річка з мостом", lake: "Широка вода" } as const;
type Place = keyof typeof places;

/** An open field with water to the east of the castle; `far` is where the other bank begins. */
function waterside(map: FieldMap, far: number, bridge: boolean): FieldMap {
  const [near, end] = [19_600, map.size];
  return {
    ...map,
    ...{ buildings: [], parks: [], squares: [], streets: [], trees: [] },
    water: [[near, 0, far, 0, far, end, near, end]],
    bridges: bridge ? [{ line: [near - 600, 16_000, far + 600, 16_000], width: 700 }] : [],
  };
}
const shapes: Record<Place, (map: FieldMap) => FieldMap> = {
  city: (map) => map,
  river: (map) => waterside(map, 22_600, false),
  bridge: (map) => waterside(map, 22_600, true),
  lake: (map) => waterside(map, map.size, false),
};

/** The yard of a castle and the ways to it: what the masonry gives, what water shuts, what a besieger chooses from. */
export function YardModule() {
  const [map, setMap] = useState<FieldMap | null>(null);
  const [place, setPlace] = useState<Place>("river");
  const [level, setLevel] = useState(1);
  const [side, setSide] = useState<CastleSide | null>(null);
  useEffect(() => {
    void loadMap("basiv-kut").then(setMap);
  }, []);
  const seen = useMemo(() => {
    if (!map) return null;
    const field = shapes[place](map);
    const ground = castleGround(field, { x: map.size / 2, y: map.size / 2 }, rules);
    if (!ground) return null;
    const pieces = readyFort(
      prepareField(scenarioMap(field, ground)),
      ground.castle,
      walkersFrom(ground),
      rules,
      level,
    );
    const sides = castleSides.map((s) => {
      const here = pieces.filter((p) => sideOfPiece(p, rules) === s);
      const count = (...kinds: StructureKind[]) => here.filter((p) => kinds.includes(p.kind)).length;
      return {
        ...{ side: s, way: ground.ways[s], worth: 0 },
        ...{ walls: count("fence"), gates: count("gate"), moats: count("moat") },
        towers: count("archer-tower", "cannon"),
      };
    });
    return { ground, sides, walls: pieces.filter((p) => isWall(p.kind)).length };
  }, [map, place, level]);
  const at = seen?.sides.find((s) => s.side === (side ?? seen.ground.side)) ?? seen?.sides[0];
  return (
    <div>
      <p>
        {(Object.keys(places) as Place[]).map((p) => (
          <button
            key={p}
            type="button"
            disabled={p === place}
            onClick={() => {
              setPlace(p);
              setSide(null);
            }}
          >
            {places[p]}
          </button>
        ))}{" "}
        {rules.limits.map((_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: levels stand in a row and never change places
          <button key={i} type="button" disabled={level === i + 1} onClick={() => setLevel(i + 1)}>
            Мулярня {i + 1}
          </button>
        ))}
      </p>
      {seen && at && (
        <InFrame>
          <div className="fb fb-hall">
            <div className="fb-hall-body">
              <section className="ui-panel" style={{ display: "grid", gap: 12, padding: 16 }}>
                <p style={{ margin: 0 }}>
                  Двір {(fortLimits(rules, level).yard * rules.step) / 100} м завширшки.{" "}
                  {besiegedFrom(seen.ground.ways)}
                </p>
                <Sides
                  castle={{
                    ...{ id: "lab", owner: "Соломія", format: "long", problem: null, worth: 0, towers: 0 },
                    ...{ side: seen.ground.side, sides: seen.sides, walls: seen.walls, yard: 0 },
                    cost: { gold: 3000, wood: 20, ore: 20 },
                  }}
                  at={at}
                  onSide={setSide}
                />
              </section>
            </div>
          </div>
        </InFrame>
      )}
    </div>
  );
}
