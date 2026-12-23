import { z } from "zod";
import { drillSchema, type TroopClassId, troopClassIds } from "./field";
import { idSchema } from "./schemas";

const count = z.number().int().min(0);
const names = z.array(z.string().min(1).max(30)).min(1);

/** What the battle writes down about every squad; a trait is earned by enough of one of them. */
export const deedIds = [
  /** Ticks spent fighting hand to hand on a bridge. */
  "bridge",
  /** Pieces of a wall or gates it brought down. */
  "breaches",
  /** Monsters it has killed. */
  "monsters",
  /** Charges that went home. */
  "charges",
  /** Enemies killed from afar. */
  "shot",
  /** Ticks of blows into a flank or the back. */
  "flank",
  /** How close it came to running, percent: 100 means a hair's breadth. */
  "strain",
  /** Share of its fighters who fell, percent. */
  "losses",
] as const;
export type DeedId = (typeof deedIds)[number];

/** content/battle/veterans.json: how squads get names, ranks, scars and traits. */
export const veteranRulesSchema = z
  .object({
    note: z.string().optional(),
    /** Bands one player can have; no new ones get a name after that. */
    most: count.max(24),
    /** A squad gets a name when it has felled so many and so many percent of it are still in line. */
    leastKills: count,
    leastLeft: count.max(100),
    /** Losses in one battle that leave a scar, percent. */
    scarAt: count.min(1).max(100),
    mostTraits: count.max(6),
    /** From the first battle on. */
    ranks: z.array(z.object({ name: z.string().min(1), battles: count.min(1), gives: drillSchema }).strict()).min(1),
    traits: z.array(
      z
        .object({
          id: idSchema,
          name: z.string().min(1),
          about: z.string().min(1),
          deed: z.enum(deedIds),
          least: count.min(1),
          /** Only in a battle that was won. */
          victory: z.boolean().default(false),
          gives: drillSchema,
        })
        .strict(),
    ),
    names: z
      .object(Object.fromEntries(troopClassIds.map((id) => [id, names])) as Record<TroopClassId, typeof names>)
      .strict(),
  })
  .strict()
  .refine((r) => r.ranks.every((rank, i) => i === 0 || rank.battles > (r.ranks[i - 1]?.battles ?? 0)), "ranks go up")
  .refine((r) => new Set(r.traits.map((t) => t.id)).size === r.traits.length, "every trait has its own id");
export type VeteranRules = z.infer<typeof veteranRulesSchema>;
export type VeteranTrait = VeteranRules["traits"][number];
