import { z } from "zod";
import { rarityIds, resourceIdSchema } from "./schemas";

export const cardsConfigSchema = z.object({
  note: z.string().optional(),
  /** Creatures in a permanent card's stack: base + perLevel × (level − 1). */
  stack: z.object({ base: z.number().int().min(1), perLevel: z.number().int().min(0) }),
  /** XP needed to go from level i+1 to i+2; the length sets the maximum level (length + 1). */
  levels: z.object({ xpToNext: z.array(z.number().int().positive()).min(1) }),
  /** How many cards go into a battle squad at each player level (index 0 = level 1); the last value holds after. */
  squadSize: z.object({ byPlayerLevel: z.array(z.number().int().min(1).max(6)).min(1) }),
  /** Permanent cards every new player gets. */
  starter: z.array(z.object({ creature: z.string().min(1) })).min(1),
  /** Where the starter cards stand in the first squad. */
  starterFormation: z.array(
    z.object({ creature: z.string().min(1), row: z.enum(["front", "back"]), slot: z.number().int().min(0).max(2) }),
  ),
  /**
   * Permanent cards lose creatures in battle as wounded (issue C5). They come back by themselves at
   * `perHour` creatures an hour per card (castle buildings with `healing` add to it), or at once for a
   * price per wounded creature by rarity.
   */
  healing: z.object({
    perHour: z.number().min(0),
    costPerCreature: z.record(z.enum(rarityIds), z.record(resourceIdSchema, z.number().int().min(0))),
  }),
});
export type CardsConfig = z.infer<typeof cardsConfigSchema>;

export type CardKind = "permanent" | "temporary";

export interface PlayerCard {
  id: string;
  creatureId: string;
  kind: CardKind;
  level: number;
  xp: number;
  /** Creatures in the stack: from the level for permanent cards, what is left for temporary ones. */
  count: number;
  /** Set while the card fights; a card fights in one battle at a time. */
  battleId: string | null;
  /** Permanent cards: creatures of the stack still wounded (not in `count`). */
  wounded: number;
  /** When the last wounded creature is back, or null if none is wounded. */
  healedAt: string | null;
  /** The card is a hero: it leads battles instead of fighting in the squad (issue H1). */
  hero: boolean;
  /** Numbered copy of a season winner's limited print run, e.g. 7 of 100 (issue #123). */
  printNumber?: number;
}

/**
 * Lazy healing: `wounded` creatures as of `since`, healing at `perHour`. Returns what is still wounded
 * at `now` and the moment to count from next time, moved on by exactly the time whole creatures took,
 * so a creature half healed keeps its progress.
 */
export function healWounds(
  wounded: number,
  since: number,
  perHour: number,
  now: number,
): { wounded: number; since: number; healedAt: number | null } {
  const HOUR = 3_600_000;
  if (wounded <= 0) return { wounded: 0, since: now, healedAt: null };
  if (perHour <= 0 || now <= since)
    return { wounded, since, healedAt: perHour > 0 ? since + (wounded / perHour) * HOUR : null };
  const healed = Math.min(wounded, Math.floor(((now - since) / HOUR) * perHour + 1e-9));
  const left = wounded - healed;
  if (left === 0) return { wounded: 0, since: now, healedAt: null };
  const next = since + (healed / perHour) * HOUR;
  return { wounded: left, since: next, healedAt: next + (left / perHour) * HOUR };
}

export interface SquadSlot {
  cardId: string;
  row: "front" | "back";
  slot: number;
}

export function maxCardLevel(config: CardsConfig): number {
  return config.levels.xpToNext.length + 1;
}

/** Level reached with this much total XP, capped at the maximum. */
export function levelFromXp(xp: number, config: CardsConfig): number {
  let level = 1;
  let left = xp;
  for (const need of config.levels.xpToNext) {
    if (left < need) break;
    left -= need;
    level += 1;
  }
  return level;
}

export function permanentStackSize(level: number, config: CardsConfig): number {
  return config.stack.base + config.stack.perLevel * (Math.max(1, level) - 1);
}

export function squadSizeFor(playerLevel: number, config: CardsConfig): number {
  const sizes = config.squadSize.byPlayerLevel;
  return sizes[Math.min(Math.max(1, playerLevel), sizes.length) - 1] as number;
}

/** Problems with a squad layout, in Ukrainian for the player, or none. Ownership is checked by the server. */
export function squadProblems(slots: SquadSlot[], maxCards: number): string[] {
  const problems: string[] = [];
  if (slots.length === 0) problems.push("у загоні має бути хоч одна картка");
  if (slots.length > maxCards) problems.push(`на твоєму рівні — не більше ${maxCards} карток`);
  const cards = new Set<string>();
  const places = new Set<string>();
  for (const s of slots) {
    if (cards.has(s.cardId)) problems.push(`картка ${s.cardId} у загоні двічі`);
    cards.add(s.cardId);
    const place = `${s.row}:${s.slot}`;
    if (places.has(place)) problems.push(`дві картки на одному місці (${place})`);
    places.add(place);
    if (!Number.isInteger(s.slot) || s.slot < 0 || s.slot > 2) problems.push(`місце ${s.slot} поза межами 0..2`);
  }
  return problems;
}
