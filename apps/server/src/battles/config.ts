import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type BattleRules, battleRulesSchema } from "@atlas/battle";
import { z } from "zod";

const dir = fileURLToPath(new URL("../../../../content/battle/", import.meta.url));

export const battleKinds = ["lair", "monster", "siege"] as const;
export type BattleKind = (typeof battleKinds)[number];

const timingSchema = z.object({
  note: z.string().optional(),
  turnSeconds: z.object({ lair: z.number().positive(), monster: z.number().positive(), siege: z.number().positive() }),
  /** How close (in cells) the player must be to the target to start. */
  startMaxCellSteps: z.number().int().min(0),
  startLocationMaxAgeMinutes: z.number().positive(),
  /** Battles at once; will become the number of heroes in phase 3. */
  parallelBattles: z.number().int().min(1),
});
export type BattleTiming = z.infer<typeof timingSchema>;

let cached: { rules: BattleRules; timing: BattleTiming } | undefined;

export function loadBattleConfig(): { rules: BattleRules; timing: BattleTiming } {
  cached ??= {
    rules: battleRulesSchema.parse(JSON.parse(readFileSync(`${dir}rules.json`, "utf8"))),
    timing: timingSchema.parse(JSON.parse(readFileSync(`${dir}timing.json`, "utf8"))),
  };
  return cached;
}
