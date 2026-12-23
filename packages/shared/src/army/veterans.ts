import type { Drill, SquadBand, TroopClassId } from "../content/field";
import type { DeedId, VeteranRules, VeteranTrait } from "../content/veterans";
import type { Rng } from "../random/rng";

/** A squad with a name of its own, as it is kept between battles. */
export interface Band {
  troop: string;
  name: string;
  /** Fighters in it now; recruits can fill it up to a full squad before a battle. */
  count: number;
  battles: number;
  wins: number;
  kills: number;
  scars: number;
  /** Ids of the traits, the first earned first. */
  traits: string[];
}

export type Deeds = Record<DeedId, number>;

/** What one battle was for one squad. */
export interface SquadTale {
  /** Fighters who came to the field and who were alive at its end. */
  sent: number;
  alive: number;
  /** Who is at home afterwards: the living and the healed. */
  back: number;
  kills: number;
  won: boolean;
  deeds: Deeds;
}

const add = (a: Drill, b: Drill): Drill => {
  const sum = { ...a };
  for (const [key, n] of Object.entries(b) as Array<[keyof Drill, number]>) sum[key] = (sum[key] ?? 0) + n;
  return sum;
};

/** Place in the list of ranks: the highest one with enough battles behind it. */
export const rankOf = (rules: VeteranRules, battles: number): number =>
  Math.max(0, rules.ranks.filter((r) => battles >= r.battles).length - 1);

/** Everything a band has learned: from its rank and from its traits. */
export function drillOf(rules: VeteranRules, band: Pick<Band, "battles" | "traits">): Drill {
  const known = rules.traits.filter((t) => band.traits.includes(t.id));
  return known.reduce((sum, t) => add(sum, t.gives), rules.ranks[rankOf(rules, band.battles)]?.gives ?? {});
}

/** A band as it stands on the field. */
export const bandInBattle = (rules: VeteranRules, id: string, band: Band): SquadBand => ({
  id,
  name: band.name,
  rank: rankOf(rules, band.battles),
  scars: band.scars,
  traits: band.traits,
  drill: drillOf(rules, band),
});

/** Traits a squad has earned in a battle, on top of those it has. */
export function earned(rules: VeteranRules, tale: SquadTale, has: readonly string[] = []): VeteranTrait[] {
  return rules.traits
    .filter((t) => !has.includes(t.id) && tale.deeds[t.deed] >= t.least && (tale.won || !t.victory))
    .slice(0, Math.max(0, rules.mostTraits - has.length));
}

/** The band after a battle; null when nobody of it was left standing. */
export function bandAfter(rules: VeteranRules, band: Band, tale: SquadTale): Band | null {
  if (tale.alive === 0) return null;
  // Those who have only stood there have not learned anything.
  const fought = tale.kills > 0 || tale.alive < tale.sent;
  if (!fought) return { ...band, count: tale.back };
  return {
    ...band,
    count: tale.back,
    battles: band.battles + 1,
    wins: band.wins + (tale.won ? 1 : 0),
    kills: band.kills + tale.kills,
    scars: band.scars + ((tale.sent - tale.alive) * 100 >= tale.sent * rules.scarAt ? 1 : 0),
    traits: [...band.traits, ...earned(rules, tale, band.traits).map((t) => t.id)],
  };
}

/** Whether a nameless squad has deserved a name, and how much: the most deserving of an army gets it. */
export function glory(rules: VeteranRules, tale: SquadTale): number {
  if (tale.kills < rules.leastKills || tale.alive * 100 < tale.sent * rules.leastLeft) return 0;
  return tale.kills + 10 * earned(rules, tale).length;
}

/** A name nobody of the player's bands has; numbered once all of them are taken. */
export function nameBand(rules: VeteranRules, kind: TroopClassId, taken: readonly string[], rng: Rng): string {
  const all = rules.names[kind];
  const free = all.filter((n) => !taken.includes(n));
  if (free.length > 0) return free[rng.int(0, free.length - 1)] as string;
  const again = all[rng.int(0, all.length - 1)] as string;
  for (let i = 2; ; i++) if (!taken.includes(`${again} ${i}`)) return `${again} ${i}`;
}
