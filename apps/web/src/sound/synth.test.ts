import { describe, expect, it } from "vitest";
import { recipeOf, soundNames, synth } from "./synth";

const rate = 12_000;
const loudness = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);

describe("synth", () => {
  it.each(soundNames)("%s is heard, whole and without clicks at the end", (name) => {
    const s = synth(name, rate);
    expect(s.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
    expect(loudness(s)).toBeGreaterThan(0.01);
    // No step from the last sample to silence, or from the end of a loop to its start.
    const after = recipeOf(name).loop ? (s[0] as number) : 0;
    expect(Math.abs((s.at(-1) as number) - after)).toBeLessThan(0.25);
  });

  it("is the same every time", () => {
    expect(synth("clash", rate)).toEqual(synth("clash", rate));
  });
});
