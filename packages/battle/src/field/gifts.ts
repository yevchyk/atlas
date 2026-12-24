import { type FieldRules, type GiftKind, giftPower, type SpellId, type Troop } from "@atlas/shared";
import { distance, pct } from "./math";
import type { FieldBattle, FieldContext, FieldSide, Squad, SquadHero } from "./types";

/** What only this hero can do. Heroes keep nothing but the id: the numbers live in the rules. */
export const giftOf = (hero: SquadHero | null, rules: FieldRules) =>
  hero?.gift === undefined ? null : (rules.gifts[hero.gift] ?? null);

export const knowsSpell = (hero: SquadHero, spell: SpellId): boolean => hero.spells?.includes(spell) ?? true;

/** Mana this hero needs for a spell. */
export function manaOf(hero: SquadHero | null, spell: SpellId, rules: FieldRules): number {
  const price = rules.spells[spell]?.mana ?? 0;
  const gift = giftOf(hero, rules);
  if (gift?.kind !== "thrift" || gift.spell !== spell) return price;
  return price - pct(price, giftPower(gift, hero?.level ?? 1));
}

/** Whether the gift of `lead` works for this squad where it stands now. */
export function isGifted(lead: Squad, squad: Squad, troop: Troop, rules: FieldRules): boolean {
  const gift = giftOf(lead.hero, rules);
  if (!gift || gift.kind === "thrift" || lead.side !== squad.side || lead.status !== "line") return false;
  return (gift.classes?.includes(troop.class) ?? true) && distance(lead, squad) <= gift.reach;
}

/** Leaders with a gift, by side: looked up once a tick. */
export type GiftedLeaders = Record<FieldSide, Squad[]>;
export function giftedLeaders(battle: FieldBattle, rules: FieldRules): GiftedLeaders {
  const of = (side: FieldSide) =>
    battle.squads.filter((s) => s.side === side && s.status === "line" && giftOf(s.hero, rules) !== null);
  return { attacker: of("attacker"), defender: of("defender") };
}

/** The strongest gift of this kind a squad feels now; two heroes do not add up. */
export function feltGift(
  leaders: GiftedLeaders,
  squad: Squad,
  kind: GiftKind,
  { rules, troops }: FieldContext,
): number {
  let best = 0;
  for (const lead of leaders[squad.side]) {
    const gift = giftOf(lead.hero, rules);
    if (gift?.kind !== kind || !isGifted(lead, squad, troops[squad.troop] as Troop, rules)) continue;
    best = Math.max(best, giftPower(gift, lead.hero?.level ?? 1));
  }
  return best;
}
