import { z } from "zod";
import { seedFromString } from "../random/rng";

/** Heroes (issue H1): content/heroes.json. */
export const heroConfigSchema = z.object({
  note: z.string().optional(),
  /** How many heroes a player may have. Each hero lets one more battle run at once. */
  maxHeroes: z.number().int().min(1).max(10),
  /** Battles a player may run at once with no hero at all. */
  battlesWithoutHero: z.number().int().min(1),
  /** A hero goes back into the squad as a card only this many hours after becoming a hero. */
  returnAfterHours: z.number().min(0),
  /** Nomad mode: without a castle, heroes change (made or returned) at most once in this many hours. */
  nomadChangeAfterHours: z.number().min(0),
  /** XP needed to go from level i+1 to i+2; the length sets the maximum level (length + 1). */
  levels: z.object({ xpToNext: z.array(z.number().int().positive()).min(1) }),
  /** The hero who leads a battle gets this share of the XP its cards get. */
  battleXpShare: z.number().min(0).max(5),
  /** A hero whose battle is lost is out for a while (issue H4). */
  defeat: z.object({
    outHours: z.number().min(0),
    /**
     * While no hero is free: "allow" starts the battle without a hero (no hero bonuses or ability);
     * "refuse" does not start it. A player who has no heroes at all always fights without one.
     */
    withoutHero: z.enum(["allow", "refuse"]),
  }),
});
export type HeroConfig = z.infer<typeof heroConfigSchema>;

export interface HeroView {
  /** A hero is a permanent card that left the squad; it keeps the card's id. */
  cardId: string;
  creatureId: string;
  level: number;
  xp: number;
  promotedAt: string;
  /** When the hero may go back into the squad. */
  returnAfter: string;
  /** The battle this hero leads, if any. */
  battleId: string | null;
  /** After a lost battle the hero is out until this moment (null: here). */
  outUntil: string | null;
}

/** Everybody who leads has a name of their own. It comes from the card, so it is the same before and after the oath. */
export function heroName([first, second]: readonly [readonly string[], readonly string[]], card: string): string {
  const seed = seedFromString(card);
  return `${first[seed % first.length]} ${second[Math.floor(seed / first.length) % second.length]}`;
}

/** Hero level reached with this much total XP, capped at the maximum. */
export function heroLevelFromXp(xp: number, config: Pick<HeroConfig, "levels">): number {
  let level = 1;
  let left = xp;
  for (const need of config.levels.xpToNext) {
    if (left < need) break;
    left -= need;
    level += 1;
  }
  return level;
}

/** Battles a player may run at once: one per hero, but never fewer than with no hero. */
export function battleLimit(heroCount: number, config: Pick<HeroConfig, "battlesWithoutHero">): number {
  return Math.max(config.battlesWithoutHero, heroCount);
}
