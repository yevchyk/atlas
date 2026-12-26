import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dwellings, troopList } from "../data";
import { portraitOf } from "../portraits";
import { fallings, scenes } from "./scenes";
import { most } from "./shader";

const art = new URL("../art/", import.meta.url);

/** Those who still wait for a painting: until then the card shows their rough 3D figure. */
const waiting = readdirSync(new URL("cards-rough/", art)).map((file) => file.replace(".webp", ""));

describe("living cards", () => {
  it("has a picture for every troop of the game, and a life of its own for every painting", () => {
    for (const { id } of troopList.filter((t) => !waiting.includes(t.id))) {
      expect(existsSync(new URL(`cards/${id}.webp`, art)), id).toBe(true);
      expect(scenes[id], id).toBeDefined();
    }
  });

  it("keeps no rough figure for a troop that has been painted", () => {
    for (const id of waiting) {
      expect(troopList.some((t) => t.id === id)).toBe(true);
      expect(existsSync(new URL(`cards/${id}.webp`, art)), id).toBe(false);
    }
  });

  it("has a picture for every building that gives fighters, or the face of whoever lives there until it is painted", () => {
    const painted = (id: string) => existsSync(new URL(`buildings/${id}.webp`, art));
    // Every nation's own ones are painted; those of finds wait for Astra.
    for (const d of dwellings) if (d.nation !== "wild") expect(painted(d.id), d.id).toBe(true);
    for (const { id, fighters } of dwellings.filter((d) => !painted(d.id)))
      expect(fighters[0] && portraitOf(fighters[0].troop), id).toBeTruthy();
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
