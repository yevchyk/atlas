import { offsetMeters } from "@atlas/shared";
import { describe, expect, it } from "vitest";
import { REST_MS, type Stride, stride, walks } from "./stride";

const home = { lat: 50.6199, lng: 26.2516 };
const after = (metres: readonly number[], every = 5_000): { last: Stride | null; now: number } =>
  metres.reduce<{ last: Stride | null; now: number }>(
    ({ last, now }, m) => ({ last: stride(last, offsetMeters(home, m, 90), now + every), now: now + every }),
    { last: null, now: 0 },
  );

describe("whoever walks", () => {
  it("is known after a few steps, and stands again after a rest", () => {
    const { last, now } = after([0, 7, 16, 24, 33]);
    expect(walks(last, now)).toBe(true);
    expect(walks(last, now + REST_MS)).toBe(false);
  });

  it("is not a phone that lies still and wanders by itself", () => {
    const { last, now } = after([0, 9, 3, 12, 0, 8]);
    expect(walks(last, now)).toBe(false);
    expect(walks(null, now)).toBe(false);
  });

  it("is not somebody who takes a step now and then", () => {
    const { last, now } = after([0, 20, 40], REST_MS + 1_000);
    expect(walks(last, now)).toBe(false);
  });
});
