import { describe, expect, it } from "vitest";
import { decorRules } from "../castle/shelf";
import { decorOf } from "../ui/art";
import { createLand, offGreen, offPlots, offRoad } from "./land";
import { housePlaces, treesOf } from "./nature";
import type { Stuff } from "./paints";
import { green, greenPlaces, heights, stairs, styles } from "./plan";
import { things } from "./things";

const points = (stuff: Stuff): number[] =>
  Object.values(stuff).flatMap((part) => (part && "position" in part ? (part as { position: number[] }).position : []));

describe("the green", () => {
  it("has a figure and a picture for every thing in the content, and none to spare", () => {
    const ids = decorRules.things.map((t) => t.id).sort();
    expect(Object.keys(things).sort()).toEqual(ids);
    expect(ids.filter((id) => !decorOf(id))).toEqual([]);
    expect(decorOf("postcard")).toBeTruthy();
    expect(greenPlaces).toHaveLength(decorRules.places);
  });

  it.each(Object.keys(things))("%s fits its ring, stands on the ground and moves without losing itself", (id) => {
    for (const style of Object.values(styles)) {
      const thing = things[id]?.(style);
      if (!thing) throw new Error(`nobody makes ${id}`);
      const all = [thing.body, ...thing.limbs.map((l) => l.stuff)].flatMap(points);
      expect(all.length).toBeGreaterThan(0);
      expect(all.every(Number.isFinite)).toBe(true);
      const body = points(thing.body);
      for (let i = 0; i < body.length; i += 3) {
        expect(Math.hypot(body[i] as number, body[i + 2] as number)).toBeLessThan(green.reach);
      }
      for (const { pose } of thing.limbs) {
        for (const since of [0, 0.05, 0.6, 2, 999]) {
          const { turn = [], move = [] } = pose(12.3, since);
          expect([...turn, ...move].every((n) => Number.isFinite(n) && Math.abs(n) < 14)).toBe(true);
        }
      }
    }
  });

  it("keeps houses, trees and buildings away from the things", () => {
    const land = createLand(false);
    const houses = housePlaces(land, 30);
    // The town has not lost its people because of the lawn.
    expect(houses.length).toBeGreaterThan(18);
    for (const { x, z, size } of houses) expect(offGreen(x, z)).toBeGreaterThan(4 * size);
    for (const { x, z } of treesOf(land, "volnytsia", [], 1).near) expect(offGreen(x, z)).toBeGreaterThan(0);
    for (const [x, z] of greenPlaces) {
      expect(offPlots(x, z)).toBeGreaterThan(green.reach);
      expect(offRoad(x, z)).toBeGreaterThan(green.reach - 0.2);
      expect(Math.abs(land.heightAt(x, z) - heights.low)).toBeLessThan(0.6);
    }
  });

  it("leads up to the market by the steps", () => {
    const land = createLand(false);
    expect(Math.abs(land.heightAt(stairs.x, stairs.foot + 1.2) - heights.low)).toBeLessThan(0.4);
    expect(Math.abs(land.heightAt(stairs.x, stairs.top - 2.2) - heights.middle)).toBeLessThan(0.5);
    let before = land.heightAt(stairs.x, stairs.foot);
    for (let z = stairs.foot; z >= stairs.top; z -= 0.5) {
      const now = land.heightAt(stairs.x, z);
      expect(now).toBeGreaterThanOrEqual(before - 0.05);
      before = now;
    }
  });
});
