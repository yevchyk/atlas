import { z } from "zod";
import { type ResourceId, resourceIdSchema } from "../content/schemas";
import type { WalletChanges } from "../economy/wallet";
import { createRng, seedFromString } from "../random/rng";

const range = z
  .tuple([z.number().int().positive(), z.number().int().positive()])
  .refine(([from, to]) => from <= to, { message: "from must not be more than to" });

/** content/world/chests.json */
export const chestRulesSchema = z
  .object({
    note: z.string().optional(),
    presence: z
      .object({ maxLocationAgeMinutes: z.number().positive(), maxCellSteps: z.number().int().min(0) })
      .strict(),
    /** By level of the chest; higher levels than listed are like the last one. */
    levels: z
      .array(
        z
          .object({
            gold: range,
            /** What finding it teaches: a level grows from walks too. */
            xp: z.number().int().min(0),
            /** One of these comes along: resource, from, to. */
            also: z.array(z.tuple([resourceIdSchema, z.number().int().positive(), z.number().int().positive()])).min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type ChestRules = z.infer<typeof chestRulesSchema>;

export const chestLevel = (level: number, rules: ChestRules): ChestRules["levels"][number] =>
  rules.levels[Math.min(Math.max(1, level), rules.levels.length) - 1] as ChestRules["levels"][number];

/** What lies in a chest. The same chest always holds the same, so opening it again changes nothing. */
export function chestLoot(id: string, level: number, rules: ChestRules): WalletChanges {
  const kind = chestLevel(level, rules);
  const rng = createRng(seedFromString(`chest:${id}`));
  const gold = rng.int(kind.gold[0], kind.gold[1]);
  const [resource, from, to] = kind.also[rng.int(0, kind.also.length - 1)] as [ResourceId, number, number];
  return {
    gold: gold + (resource === "gold" ? rng.int(from, to) : 0),
    ...(resource === "gold" ? {} : { [resource]: rng.int(from, to) }),
  };
}
