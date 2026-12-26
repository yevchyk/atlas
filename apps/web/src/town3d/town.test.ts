import type { PlayerNation } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import buildingsJson from "../../../../content/buildings.json";
import { sources } from "../battle3d/data";
import { commonMakers } from "./common";
import { hourOf } from "./hour";
import { createLand, riverHalf, riverLine, roadLines, wallLine } from "./land";
import { nationMakers } from "./nations";
import { hidesTown, treesOf } from "./nature";
import { Stuff } from "./paints";
import { arrival, gate, heights, type PlotName, plotOf, plots, styles } from "./plan";
import { canDraw } from "./scene";

const playerNations = Object.keys(styles) as PlayerNation[];
const own = sources([]).dwellings;
const levels: Array<[id: string, most: number, nations: PlayerNation[]]> = [
  ...buildingsJson.map((b): [string, number, PlayerNation[]] => [b.id, b.levels.length, [...playerNations]]),
  // What is found elsewhere is on the list of houses: the hill has places only for those of the nation.
  ...own.flatMap(
    (d): Array<[string, number, PlayerNation[]]> => (d.nation === "wild" ? [] : [[d.id, d.cost.length, [d.nation]]]),
  ),
];

/** Every number of every face a building is made of. */
const points = (stuff: Stuff): number[] =>
  Object.values(stuff).flatMap((part) => (part && "position" in part ? (part as { position: number[] }).position : []));

describe("the town in 3D", () => {
  it("has a place and a look for every building of a castle and of its nation", () => {
    expect(levels.map(([id]) => id).filter((id) => !canDraw(id))).toEqual([]);
  });

  it("gives every building of one nation a place of its own", () => {
    for (const nation of playerNations) {
      const taken = own.filter((d) => d.nation === nation).map((d) => plotOf[d.id]);
      expect(new Set(taken).size).toBe(taken.length);
    }
  });

  it.each(levels)("builds %s at each of its levels, bigger every time and within its place", (id, most, nations) => {
    const make = { ...commonMakers, ...nationMakers }[id];
    if (!make) throw new Error(`nobody builds ${id}`);
    const plot = plots[plotOf[id] as PlotName];
    expect(plot.tall.length).toBeGreaterThan(most);
    for (const nation of nations) {
      let before = 0;
      for (let level = 1; level <= most; level++) {
        const stuff = new Stuff();
        make(stuff, level, styles[nation]);
        const all = points(stuff);
        expect(all.every(Number.isFinite)).toBe(true);
        expect(all.length).toBeGreaterThan(before);
        before = all.length;
        let far = 0;
        for (let i = 0; i < all.length; i += 3) far = Math.max(far, Math.hypot(all[i] as number, all[i + 2] as number));
        // The crown keeps its towers at the very edge; elsewhere a fence or a cart may stick out a little.
        expect(far).toBeLessThan(plot.reach * 1.5);
      }
    }
  });

  it("leaves the forest standing where it does not hide the town from the eye that flies in", () => {
    const land = createLand(false);
    const [first] = arrival;
    if (!first) throw new Error("nobody flies in");
    const [x, z] = [(first.eye[0] * 2) / 3, (first.eye[2] * 2) / 3];
    expect(hidesTown(x, z, land.heightAt(x, z) + 40)).toBe(true);
    expect(hidesTown(x, z, land.heightAt(x, z))).toBe(false);
    expect(hidesTown(0, -200, 200)).toBe(false);
    expect(treesOf(land, "kniazivstvo", [], 1).far.length).toBeGreaterThan(2000);
  });

  it("keeps the places apart, inside the walls and on their terraces", () => {
    const list = Object.entries(plots);
    const wall = wallLine(120);
    const { heightAt } = createLand(false);
    for (const [name, p] of list) {
      for (const [other, q] of list) {
        if (name < other) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan((p.reach + q.reach) * 0.9);
      }
      expect(Math.min(...wall.map(([x, z]) => Math.hypot(p.x - x, p.z - z)))).toBeGreaterThan(p.reach * 0.8);
      const ground = heightAt(p.x, p.z);
      expect(Math.min(...[heights.low, heights.middle, heights.crown].map((h) => Math.abs(h - ground)))).toBeLessThan(
        1,
      );
    }
  });

  it("leads the road from the bridge through the gate, and the river under it", () => {
    const { heightAt } = createLand(true);
    const main = roadLines[0]?.line ?? [];
    expect(Math.min(...main.map(([x, z]) => Math.hypot((x as number) - gate.x, (z as number) - gate.z)))).toBeLessThan(
      3,
    );
    // Up to the market square, over nobody else's yard.
    const others = Object.entries(plots).filter(([name]) => name !== "square");
    for (const [, p] of others) {
      expect(Math.min(...main.map(([x, z]) => Math.hypot((x as number) - p.x, (z as number) - p.z)))).toBeGreaterThan(
        p.reach,
      );
    }
    const [x1, z1] = main.at(-1) as [number, number];
    expect(Math.hypot(x1 - plots.square.x, z1 - plots.square.z)).toBeLessThan(plots.square.reach);
    expect(riverHalf).toBeGreaterThan(8);
    for (const [x, z] of riverLine) expect(heightAt(x as number, z as number)).toBeLessThan(heights.water);
  });

  it("follows the clock on the wall", () => {
    const at = (h: number) => hourOf(new Date(2026, 9, 1, h));
    expect([at(6), at(12), at(18), at(23), at(3)]).toEqual(["morning", "day", "evening", "night", "night"]);
  });
});
