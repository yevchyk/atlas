import { describe, expect, it } from "vitest";
import { Trail } from "./trail";

describe("Trail", () => {
  it("knows whose flag has just been under the finger", () => {
    const trail = new Trail();
    trail.leave("d1", 100, 200, 0);
    trail.leave("d1", 160, 200, 300);
    expect(trail.was(104, 196, 500)).toBe("d1");
    expect(trail.was(160, 210, 500)).toBe("d1");
    expect(trail.was(240, 200, 500)).toBeNull();
  });

  it("means the last one that went by", () => {
    const trail = new Trail();
    trail.leave("d1", 100, 200, 0);
    trail.leave("d2", 104, 202, 200);
    expect(trail.was(100, 200, 300)).toBe("d2");
  });

  it("forgets what was there long ago", () => {
    const trail = new Trail();
    trail.leave("d1", 100, 200, 0);
    expect(trail.was(100, 200, 900)).toBeNull();
    trail.leave("d2", 10, 10, 900);
    trail.turn(900);
    expect(trail.was(100, 200, 100)).toBeNull();
    expect(trail.was(10, 10, 1000)).toBe("d2");
  });
});
