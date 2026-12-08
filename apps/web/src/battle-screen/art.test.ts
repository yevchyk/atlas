import { describe, expect, it } from "vitest";
import { animationFrames, creatureArt } from "./art";

describe("battle art", () => {
  it("falls back to the placeholder portrait from the manifest", () => {
    const art = creatureArt("moss-sentinel");
    expect(art.portrait.key).toBe("portrait:portrait-placeholder");
    expect(art.portrait.url).not.toBe("");
    expect(art.portrait.svg).toBe(true);
    expect(art.atlas).toBeUndefined();
    expect(creatureArt("no-such-creature").portrait.key).toBe("portrait:portrait-placeholder");
  });

  it("picks an animation's frames in number order", () => {
    const names = ["idle-1", "attack-10", "attack-2", "idle-0", "attack_1", "attacker", "hit", "death/0"];
    expect(animationFrames(names, "attack")).toEqual(["attack_1", "attack-2", "attack-10"]);
    expect(animationFrames(names, "idle")).toEqual(["idle-0", "idle-1"]);
    expect(animationFrames(names, "hit")).toEqual(["hit"]);
    expect(animationFrames(names, "death")).toEqual(["death/0"]);
    expect(animationFrames(names, "ability")).toEqual([]);
    expect(animationFrames(["attack-0.png", "attack-1.png"], "attack")).toEqual(["attack-0.png", "attack-1.png"]);
  });
});
