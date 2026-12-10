import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { lairReward, rewardsConfigSchema } from "./rewards";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const config = rewardsConfigSchema.parse(
  JSON.parse(readFileSync(resolve(repoRoot, "content/battle/rewards.json"), "utf8")),
);
const stacks = [
  { creatureId: "moss-sentinel", count: 10 },
  { creatureId: "cog-gunner", count: 6 },
];

describe("lairReward", () => {
  it("is the same for the same battle", () => {
    expect(lairReward("b-1", 2, true, stacks, config)).toEqual(lairReward("b-1", 2, true, stacks, config));
  });

  it("grows with the lair's level", () => {
    const one = lairReward("b-2", 1, true, stacks, config);
    const three = lairReward("b-2", 3, true, stacks, config);
    expect(three.resources.gold).toBe(3 * (one.resources.gold ?? 0));
    expect(three.xp).toBe(3 * one.xp);
  });

  it("sometimes brings temporary creatures and rare resources, from the beaten stacks", () => {
    const rewards = Array.from({ length: 200 }, (_, i) => lairReward(`b-${i}`, 2, true, stacks, config));
    const recruits = rewards.filter((r) => r.recruit);
    expect(recruits.length).toBeGreaterThan(60);
    expect(recruits.length).toBeLessThan(140);
    for (const r of recruits) expect(["moss-sentinel", "cog-gunner"]).toContain(r.recruit?.creatureId);
    expect(
      rewards.some(
        (r) =>
          (r.resources.gems ?? 0) +
            (r.resources.crystal ?? 0) +
            (r.resources.mercury ?? 0) +
            (r.resources.sulfur ?? 0) >
          0,
      ),
    ).toBe(true);
  });

  it("pays only some XP for a loss", () => {
    const loss = lairReward("b-3", 2, false, stacks, config);
    expect(loss).toEqual({ resources: {}, recruit: null, xp: 20 });
  });
});
