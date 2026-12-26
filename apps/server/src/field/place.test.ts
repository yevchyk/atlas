import { openLane, prepareField, walkable } from "@atlas/battle/field";
import { fieldMapSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { around, type Drawn, drawnTiles, drawTown } from "../test/tiles";
import { cutPlace } from "./place";
import { tilesAround } from "./tiles";

const here = { lat: 50.6199, lng: 26.2516 };
const at = around(here.lat, here.lng);
const cut = (features: Drawn[], options = {}) =>
  cutPlace(drawnTiles(features), here, { id: "place-x", name: "Лігво", ...options });
const ground = (x: number, y: number, w: number, h: number) => [
  [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)],
];

describe("a battle field cut from map tiles", () => {
  it("takes the streets, houses and water of the place, with its names", async () => {
    const found = await cut(drawTown(here.lat, here.lng));
    const map = fieldMapSchema.parse(found?.map);
    expect(map).toMatchObject({ id: "place-x", name: "Головна вулиця", city: "Дослідне", size: 32_000 });
    expect(map.credit).toContain("OpenStreetMap");
    expect(map.buildings.length).toBeGreaterThanOrEqual(8);
    expect(map.buildings.every((b) => b.height === 120)).toBe(true);
    expect(map.water).toHaveLength(1);
    expect(map.bridges.length).toBeGreaterThan(0);
    expect(map.parks).toHaveLength(1);
    expect(found?.spot).toEqual({ x: 16_000, y: 16_000 });
    expect(walkable(prepareField(map))).toBeGreaterThan(60);
  });

  it("gives the same field every time", async () => {
    const town = drawTown(here.lat, here.lng);
    expect(await cut(town)).toEqual(await cut(town));
  });

  it("puts both armies across from each other on open ground", async () => {
    const zones = (await cut(drawTown(here.lat, here.lng)))?.map.zones;
    expect(zones).toBeDefined();
    if (!zones) return;
    expect((zones.attacker.facing + 8) % 16).toBe(zones.defender.facing);
    expect(Math.hypot(zones.attacker.x - zones.defender.x, zones.attacker.y - zones.defender.y)).toBeGreaterThan(
      18_000,
    );
  });

  it("looks for open ground between the armies when it is asked to, and takes the best there is", async () => {
    const roofs = (from: number, to: number): Drawn[] => {
      const list: Drawn[] = [];
      // Houses with narrow lanes between them: there is a way, and nothing to be seen on it.
      for (let x = from; x < to; x += 26)
        for (let y = -160; y < 160; y += 26)
          list.push({ layer: "building", tags: { render_height: 12 }, area: ground(x, y, 18, 18) });
      return list;
    };
    const near = await cut([...roofs(-60, 60)]);
    const wide = await cut([...roofs(-60, 60)], { lane: 80 });
    expect(near && wide).toBeTruthy();
    if (!near || !wide) return;
    expect(openLane(near.map)).toBeLessThan(80);
    expect(openLane(wide.map)).toBeGreaterThanOrEqual(80);
    // Nothing is open enough here, and there is still a battle.
    const crowded = await cut([...roofs(-500, 500)], { lane: 99 });
    expect(crowded).not.toBeNull();
  });

  it("moves away from a cemetery and gives up in the middle of one", async () => {
    const town = drawTown(here.lat, here.lng);
    const beside = await cut([
      ...town,
      { layer: "landuse", tags: { class: "cemetery" }, area: ground(120, -100, 300, 200) },
    ]);
    expect(beside).not.toBeNull();
    // The field has gone to the west, so the place itself is now east of its middle.
    expect(beside?.spot.x).toBeGreaterThan(16_000);
    const inside = await cut([
      ...town,
      { layer: "landuse", tags: { class: "military" }, area: ground(-900, -900, 1800, 1800) },
    ]);
    expect(inside).toBeNull();
  });

  it("respects the forbidden zones of the game as well", async () => {
    const town = drawTown(here.lat, here.lng);
    const north = await cut(town, { forbidden: async (p: { lat: number }) => p.lat > here.lat + 0.0005 });
    expect(north?.spot.y).toBeLessThan(16_000);
    expect(await cut(town, { forbidden: async () => true })).toBeNull();
  });

  it("finds no field on a lake or where the map is empty", async () => {
    expect(await cut([{ layer: "water", tags: { class: "lake" }, area: ground(-900, -900, 1800, 1800) }])).toBeNull();
    expect(await cutPlace(async () => null, here, { id: "p", name: "Лігво" })).toBeNull();
  });

  it("asks only for the tiles around the place", () => {
    const tiles = tilesAround(here, 500);
    expect(tiles.length).toBeGreaterThanOrEqual(1);
    expect(tiles.length).toBeLessThanOrEqual(4);
    expect(tiles.every((t) => t.z === 14)).toBe(true);
  });
});
