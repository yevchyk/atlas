import { describe, expect, it } from "vitest";
import { setPlayerCreatures } from "../ugc/playerCreatures";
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

  it("draws a player card with its uploaded art", () => {
    setPlayerCreatures([
      {
        id: "ugc-abc123abc123",
        name: "Рак",
        lore: "Стереже броди.",
        faction: "grove-wardens",
        element: "water",
        role: "tank",
        attack: "melee",
        rarity: "common",
        stats: { hp: 60, attack: 3, defense: 4, speed: 2 },
        abilities: ["shield-wall"],
        art: { portrait: "portrait-placeholder", url: "/api/ugc/art/0b0f4f9e-6a4b-4f43-9d0c-0d2a3f5e6a7b" },
        source: "community",
        author: "Автор",
        status: "active",
      },
    ]);
    expect(creatureArt("ugc-abc123abc123").portrait).toEqual({
      key: "portrait:ugc-abc123abc123",
      url: "/api/ugc/art/0b0f4f9e-6a4b-4f43-9d0c-0d2a3f5e6a7b",
      svg: false,
    });
    setPlayerCreatures([]);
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
