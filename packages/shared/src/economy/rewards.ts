import { z } from "zod";
import { type ResourceId, resourceIdSchema } from "../content/schemas";
import { createRng, seedFromString } from "../random/rng";
import { rareResources } from "./outposts";

export const rewardsConfigSchema = z.object({
  note: z.string().optional(),
  lair: z.object({
    /** Per lair level. */
    resources: z.record(resourceIdSchema, z.number().int().min(0)),
    rare: z.object({ chancePerLevel: z.number().min(0).max(1), amountPerLevel: z.number().int().min(0) }),
    /** A share of one beaten stack may join the winner as temporary creatures. */
    recruit: z.object({ chance: z.number().min(0).max(1), shareOfStack: z.number().min(0).max(1) }),
    /** XP to every card that fought: perLevel × level on a win, × lossShare on a loss or draw. */
    xp: z.object({ perLevel: z.number().int().min(0), lossShare: z.number().min(0).max(1) }),
  }),
});
export type RewardsConfig = z.infer<typeof rewardsConfigSchema>;

export interface BattleReward {
  resources: Partial<Record<ResourceId, number>>;
  /** Temporary creatures that join the winner. */
  recruit: { creatureId: string; count: number } | null;
  /** XP for each card that fought. */
  xp: number;
}

/**
 * What beating (or losing to) a lair pays. Pure: the same battle id always gives the same reward, so
 * asking again can never produce a different or a second payout.
 */
export function lairReward(
  battleId: string,
  level: number,
  won: boolean,
  lairStacks: Array<{ creatureId: string; count: number }>,
  config: RewardsConfig,
): BattleReward {
  const rules = config.lair;
  const xp = Math.round(rules.xp.perLevel * level * (won ? 1 : rules.xp.lossShare));
  if (!won) return { resources: {}, recruit: null, xp };

  const rng = createRng(seedFromString(`reward:${battleId}`));
  const resources: Partial<Record<ResourceId, number>> = {};
  for (const [resource, perLevel] of Object.entries(rules.resources) as Array<[ResourceId, number]>) {
    if (perLevel > 0) resources[resource] = perLevel * level;
  }
  if (rng.chance(Math.min(1, rules.rare.chancePerLevel * level)) && rules.rare.amountPerLevel > 0) {
    const rare = rareResources[rng.int(0, rareResources.length - 1)] as ResourceId;
    resources[rare] = (resources[rare] ?? 0) + rules.rare.amountPerLevel * level;
  }
  let recruit: BattleReward["recruit"] = null;
  if (lairStacks.length > 0 && rng.chance(rules.recruit.chance)) {
    const stack = lairStacks[rng.int(0, lairStacks.length - 1)] as { creatureId: string; count: number };
    const count = Math.max(1, Math.round(stack.count * rules.recruit.shareOfStack));
    recruit = { creatureId: stack.creatureId, count };
  }
  return { resources, recruit, xp };
}
