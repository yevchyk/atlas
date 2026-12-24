import { describe, expect, it } from "vitest";
import { facesOf } from "./face";

describe("the player's face", () => {
  it("is one of the own people or a beast the player has beaten", () => {
    const bestiary = {
      wolf: { felled: 40, won: 1 },
      bear: { felled: 3, won: 0 },
      "made-in-forge": { felled: 9, won: 2 },
    };
    const faces = facesOf({ nation: "zona", bestiary });
    expect(faces[0]).toBe("stalker");
    expect(faces).toContain("wolf");
    // Met but not beaten, and a fighter without a painting.
    expect(faces).not.toContain("bear");
    expect(faces).not.toContain("made-in-forge");
  });

  it("nobody is offered twice", () => {
    const faces = facesOf({ nation: null, bestiary: { kozak: { felled: 1, won: 1 } } });
    expect(new Set(faces).size).toBe(faces.length);
  });
});
