import { z } from "zod";
import { idSchema } from "../content/schemas";

/**
 * Hero skills (issue H2): five free branches, effects as data. Only effects that already have
 * somewhere to act are listed; magic comes later.
 */
export const heroEffectKinds = [
  /** Share added to the attack of the squad the hero leads. */
  "battle-attack",
  /** Share added to the defense of the squad the hero leads. */
  "battle-defense",
  /** Share taken off building costs in the castle. */
  "build-cost",
  /** Share taken off building times in the castle. */
  "build-time",
  /** Extra points the player sees around them. */
  "view-points",
] as const;
export type HeroEffectKind = (typeof heroEffectKinds)[number];
export type HeroEffects = Partial<Record<HeroEffectKind, number>>;

export const heroSkillSchema = z.object({
  id: idSchema,
  branch: idSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  /** 1, 2 or 3: higher tiers need points spent in the branch first (`tierPoints`). */
  tier: z.number().int().min(1).max(3),
  maxRank: z.number().int().min(1).max(5),
  effect: z.object({ kind: z.enum(heroEffectKinds), perRank: z.number().positive() }),
});
export type HeroSkill = z.infer<typeof heroSkillSchema>;

export const heroSkillsConfigSchema = z
  .object({
    note: z.string().optional(),
    /** Skill points a hero has at each level: level × this. */
    pointsPerLevel: z.number().int().min(1),
    /** Points spent in a branch before its tier 2 and tier 3 skills open (index 0 = tier 1). */
    tierPoints: z.tuple([z.literal(0), z.number().int().min(0), z.number().int().min(0)]),
    /** The most an effect can add up to, whatever the skills (shares as 0..1). */
    caps: z.record(z.enum(heroEffectKinds), z.number().positive()),
    branches: z.array(z.object({ id: idSchema, name: z.string().min(1), description: z.string().min(1) })).min(1),
    skills: z.array(heroSkillSchema).min(1),
  })
  .superRefine((config, ctx) => {
    const branches = new Set(config.branches.map((b) => b.id));
    const ids = new Set<string>();
    for (const skill of config.skills) {
      if (!branches.has(skill.branch)) ctx.addIssue({ code: "custom", message: `${skill.id}: unknown branch` });
      if (ids.has(skill.id)) ctx.addIssue({ code: "custom", message: `${skill.id}: duplicate id` });
      ids.add(skill.id);
    }
  });
export type HeroSkillsConfig = z.infer<typeof heroSkillsConfigSchema>;

/** Skills a hero has learned: skill id → rank. */
export type HeroSkillRanks = Record<string, number>;

export function skillPoints(level: number, config: Pick<HeroSkillsConfig, "pointsPerLevel">): number {
  return Math.max(1, level) * config.pointsPerLevel;
}

export function spentPoints(ranks: HeroSkillRanks): number {
  return Object.values(ranks).reduce((sum, rank) => sum + rank, 0);
}

export type LearnProblem = "unknown_skill" | "max_rank" | "no_points" | "tier_locked";

/** Whether a hero of `level` with `ranks` can learn one more rank of `skillId`. */
export function learnProblem(
  level: number,
  ranks: HeroSkillRanks,
  skillId: string,
  config: HeroSkillsConfig,
): LearnProblem | null {
  const skill = config.skills.find((s) => s.id === skillId);
  if (!skill) return "unknown_skill";
  if ((ranks[skillId] ?? 0) >= skill.maxRank) return "max_rank";
  if (spentPoints(ranks) >= skillPoints(level, config)) return "no_points";
  const inBranch = config.skills
    .filter((s) => s.branch === skill.branch)
    .reduce((sum, s) => sum + (ranks[s.id] ?? 0), 0);
  if (inBranch < (config.tierPoints[skill.tier - 1] ?? 0)) return "tier_locked";
  return null;
}

/** What a hero's skills add up to, each effect within its cap. */
export function heroEffects(ranks: HeroSkillRanks, config: HeroSkillsConfig): HeroEffects {
  const effects: HeroEffects = {};
  for (const skill of config.skills) {
    const rank = ranks[skill.id] ?? 0;
    if (rank <= 0) continue;
    const kind = skill.effect.kind;
    effects[kind] = (effects[kind] ?? 0) + skill.effect.perRank * rank;
  }
  for (const kind of Object.keys(effects) as HeroEffectKind[]) {
    const cap = config.caps[kind];
    if (cap !== undefined) effects[kind] = Math.min(cap, effects[kind] ?? 0);
  }
  return effects;
}

/**
 * Effects that work for the player outside battle (building, view): the best value among their
 * heroes, so many weak heroes do not stack into one strong one.
 */
export function bestEffects(all: readonly HeroEffects[]): HeroEffects {
  const best: HeroEffects = {};
  for (const effects of all) {
    for (const [kind, value] of Object.entries(effects) as Array<[HeroEffectKind, number]>) {
      best[kind] = Math.max(best[kind] ?? 0, value);
    }
  }
  return best;
}
