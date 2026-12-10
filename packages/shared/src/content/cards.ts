import { z } from "zod";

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
