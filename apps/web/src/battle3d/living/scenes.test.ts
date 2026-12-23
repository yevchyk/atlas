import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dwellings, troopList } from "../data";
import { fallings, scenes } from "./scenes";
import { most } from "./shader";

const art = new URL("../art/", import.meta.url);

describe("living cards", () => {
  it("has a picture and a life of its own for every troop of the game", () => {
    for (const { id } of troopList) {
      expect(existsSync(new URL(`cards/${id}.webp`, art)), id).toBe(true);
      expect(scenes[id], id).toBeDefined();
    }
  });

  it("has a picture for every building that gives fighters", () => {
    for (const { id } of dwellings) expect(existsSync(new URL(`buildings/${id}.webp`, art)), id).toBe(true);
  });

  it("moves nothing further than the eye believes and fits the shader", () => {
    for (const [id, scene] of Object.entries(scenes)) {
      expect(scene.sways?.length ?? 0, id).toBeLessThanOrEqual(most.sways);
      expect(scene.glows?.length ?? 0, id).toBeLessThanOrEqual(most.glows);
      expect(scene.plumes?.length ?? 0, id).toBeLessThanOrEqual(most.plumes);
      expect(scene.breath?.by ?? 0, id).toBeLessThanOrEqual(0.04);
      for (const { by } of scene.sways ?? []) expect(Math.hypot(...by), id).toBeLessThanOrEqual(0.034);
      if (scene.falling) expect(fallings[scene.falling.kind]).toBeDefined();
    }
  });

  it("keeps large paintings only for cards that exist", () => {
    const large = new URL("cards-large/", art);
    if (!existsSync(large)) return;
    for (const file of readdirSync(large)) expect(existsSync(new URL(`cards/${file}`, art)), file).toBe(true);
  });
});
