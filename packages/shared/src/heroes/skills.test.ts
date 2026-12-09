import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bestEffects, heroEffectKinds, heroEffects, heroSkillsConfigSchema, learnProblem, skillPoints } from "./skills";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const config = heroSkillsConfigSchema.parse(
  JSON.parse(readFileSync(resolve(repoRoot, "content/heroes-skills.json"), "utf8")),
);

describe("content/heroes-skills.json", () => {
  it("has the five branches, each with a skill anyone can start with", () => {
    expect(config.branches.map((b) => b.name)).toEqual(["Мандрівник", "Полководець", "Будівничий", "Маг", "Технік"]);
    for (const branch of config.branches) {
      expect(config.skills.some((s) => s.branch === branch.id && s.tier === 1)).toBe(true);
    }
  });

  it("caps every effect kind", () => {
    for (const kind of heroEffectKinds) expect(config.caps[kind]).toBeGreaterThan(0);
  });

  it("rejects a skill in an unknown branch", () => {
    const broken = structuredClone(config);
    (broken.skills[0] as { branch: string }).branch = "nowhere";
    expect(heroSkillsConfigSchema.safeParse(broken).success).toBe(false);
  });
});

describe("hero skills", () => {
  it("give one point per level", () => {
    expect(skillPoints(1, config)).toBe(1);
    expect(skillPoints(4, config)).toBe(4);
  });

  it("need free points, stop at the top rank and open higher tiers after points in the branch", () => {
    expect(learnProblem(1, {}, "onslaught", config)).toBeNull();
    expect(learnProblem(1, { onslaught: 1 }, "formation", config)).toBe("no_points");
    expect(learnProblem(9, { onslaught: 3 }, "onslaught", config)).toBe("max_rank");
    expect(learnProblem(9, { onslaught: 1 }, "war-cry", config)).toBe("tier_locked");
    expect(learnProblem(9, { onslaught: 1, formation: 1 }, "war-cry", config)).toBeNull();
    // Points in another branch do not open this one.
    expect(learnProblem(9, { thrift: 3 }, "war-cry", config)).toBe("tier_locked");
    expect(learnProblem(9, {}, "no-such-skill", config)).toBe("unknown_skill");
  });

  it("add up effects per rank, within the caps", () => {
    expect(heroEffects({ onslaught: 2, calibration: 1 }, config)["battle-attack"]).toBeCloseTo(0.08, 9);
    expect(heroEffects({ "far-sight": 3, "star-map": 2 }, config)["view-points"]).toBe(12);
    const capped = heroEffects(
      { thrift: 3, "master-builder": 2 },
      { ...config, caps: { ...config.caps, "build-cost": 0.2 } },
    );
    expect(capped["build-cost"]).toBe(0.2);
  });

  it("take the best of the player's heroes outside battle", () => {
    expect(bestEffects([{ "build-cost": 0.1 }, { "build-cost": 0.15, "view-points": 2 }])).toEqual({
      "build-cost": 0.15,
      "view-points": 2,
    });
  });
});
