import { describe, expect, it } from "vitest";
import { scoreInWords } from "./score";

describe("the score of friendly battles", () => {
  it("is told to one of the two, and not before the first battle", () => {
    expect(scoreInWords({ own: 0, foe: 0 })).toBeNull();
    expect(scoreInWords({ own: 3, foe: 2 })).toBe("Рахунок 3 : 2 на твою користь.");
    expect(scoreInWords({ own: 1, foe: 1 })).toBe("Рахунок 1 : 1, порівну.");
    expect(scoreInWords({ own: 0, foe: 4 })).toBe("Рахунок 0 : 4, час відігратися.");
  });
});
