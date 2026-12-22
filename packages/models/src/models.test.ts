import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type ModelRecipe, type ModelRecipeInput, modelRecipeSchema } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { buildModel, clipNames, clipRow, lodFor, nationPalettes, outfitsOf, paletteOf } from ".";

const folder = resolve(dirname(fileURLToPath(import.meta.url)), "../../../content/models");
const recipes: ModelRecipe[] = readdirSync(folder).map((f) =>
  modelRecipeSchema.parse(JSON.parse(readFileSync(join(folder, f), "utf8"))),
);
const recipe = (more: Partial<ModelRecipeInput>): ModelRecipe =>
  modelRecipeSchema.parse({ id: "test", name: "Проба", nation: "volnytsia", kind: "infantry", ...more });

describe("3D fighters", () => {
  it.each(recipes.map((r) => [r.id, r] as const))("%s is built whole", (_, r) => {
    const model = buildModel(r);
    expect(model.height).toBeGreaterThan(0.2);
    expect(model.variants.length).toBeGreaterThan(0);
    for (const { lods } of model.variants) {
      const triangles = lods.map((g) => (g.index?.count ?? 0) / 3);
      expect(triangles).toHaveLength(3);
      // Every next level is plainer, and the farthest one is cheap enough for hundreds of figures.
      expect(triangles[1]).toBeLessThan(triangles[0] as number);
      expect(triangles[2]).toBeLessThan(triangles[1] as number);
      expect(triangles[2]).toBeGreaterThan(20);
      for (const g of lods) {
        for (const name of ["position", "normal", "uv"]) {
          expect([...(g.getAttribute(name).array as Float32Array)].every(Number.isFinite), name).toBe(true);
        }
      }
    }
    expect(model.matrices.every(Number.isFinite)).toBe(true);
    for (const name of clipNames) {
      const clip = model.clips[name];
      expect(clip.frames).toBeGreaterThan(1);
      expect(clip.start + clip.frames).toBeLessThanOrEqual(model.rows);
    }
  });

  it("gives every part of the skin a place inside the picture", () => {
    const model = buildModel(recipes.find((r) => r.id === "kozak") as ModelRecipe, { lods: [0] });
    const parts = Object.values(model.layout);
    expect(parts.length).toBeGreaterThan(5);
    for (const p of parts) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + p.w).toBeLessThanOrEqual(1.0001);
      expect(p.y + p.h).toBeLessThanOrEqual(1.0001);
    }
  });

  it("dresses fighters of one squad differently", () => {
    const outfits = outfitsOf(recipe({ human: { parts: { hat: ["papakha", "none", "helmet"], main: "sabre" } } }));
    expect(new Set(outfits.map((o) => o.hat)).size).toBeGreaterThan(1);
    expect(outfits.every((o) => o.main === "sabre")).toBe(true);
  });

  it("never sends a woman to battle undressed", () => {
    const [outfit] = outfitsOf(recipe({ human: { build: { sex: "female" }, parts: { torso: "bare" } } }));
    expect(outfit?.torso).not.toBe("bare");
  });

  it("takes colours of the nation unless the recipe has its own", () => {
    const own = paletteOf(recipe({ human: {}, palette: { cloth: "#123456" } }));
    expect(own.cloth).toBe("#123456");
    expect(own.trim).toBe(nationPalettes.volnytsia.trim);
  });

  it("refuses a recipe without a body and a bird with a rider", () => {
    const base = { id: "test", name: "Проба", nation: "wild", kind: "swarm" };
    expect(modelRecipeSchema.safeParse(base).success).toBe(false);
    expect(modelRecipeSchema.safeParse({ ...base, bird: { kind: "crow" }, human: {} }).success).toBe(false);
  });

  it("loops clips that loop and holds the last frame of those that do not", () => {
    const { clips } = buildModel(recipes[0] as ModelRecipe, { lods: [2] });
    expect(clipRow(clips.idle, clips.idle.seconds * 3)).toBeCloseTo(0);
    expect(clipRow(clips.die, 99)).toBe(clips.die.frames - 1);
  });

  it("draws plainer figures farther away", () => {
    expect([lodFor(400), lodFor(100), lodFor(20)]).toEqual([0, 1, 2]);
  });
});
