import type { ResourceId } from "../content/schemas";
import type { Amounts } from "../economy/outposts";
import type { WalletChanges } from "../economy/wallet";
import type { SiegeRules } from "./castle";

/** What a set of resources is worth in gold at the market's values. */
export function goldValue(amounts: Amounts, values: Partial<Record<ResourceId, number>>): number {
  let total = 0;
  for (const [resource, amount] of Object.entries(amounts) as Array<[ResourceId, number]>) {
    total += (amount ?? 0) * (values[resource] ?? 0);
  }
  return total;
}

/** The most a won siege can take from a castle, in gold: the plunder share of its storage caps. */
export function plunderCeiling(caps: Amounts, values: Partial<Record<ResourceId, number>>, rules: SiegeRules): number {
  return goldValue(caps, values) * rules.plunderShare;
}

/**
 * What the siege engines cost (issue C8). Same level: the base. A weaker defender makes them dearer
 * (and never cheaper than `weakerMargin` × what the siege could take), a stronger one cheaper.
 */
export function siegeEngineCost(
  attackerLevel: number,
  defenderLevel: number,
  lootCeilingGold: number,
  values: Partial<Record<ResourceId, number>>,
  rules: SiegeRules,
): WalletChanges {
  const { base, perLevelBelow, perLevelAbove, minShare, weakerMargin } = rules.engineCost;
  const gap = attackerLevel - defenderLevel;
  let factor = gap > 0 ? 1 + gap * perLevelBelow : Math.max(minShare, 1 + gap * perLevelAbove);
  if (gap > 0) {
    const baseValue = goldValue(base, values);
    if (baseValue > 0) factor = Math.max(factor, (lootCeilingGold * weakerMargin) / baseValue);
  }
  const cost: WalletChanges = {};
  for (const [resource, amount] of Object.entries(base) as Array<[ResourceId, number]>) {
    const scaled = Math.ceil(amount * factor);
    if (scaled > 0) cost[resource] = scaled;
  }
  return cost;
}

export type SiegeProblem =
  | "not_found"
  | "own_castle"
  | "level_too_low"
  | "location_required"
  | "too_far"
  | "under_siege"
  | "shielded"
  | "too_many_battles"
  | "insufficient_resources";

/** What the attacker sees before besieging: the price and whatever stands in the way. */
export interface SiegePreview {
  castleId: string;
  defenderLevel: number;
  cost: WalletChanges;
  /** Distance from the attacker's cell to the castle's public point, if known. */
  distance: number | null;
  problems: SiegeProblem[];
}

/** What a lost siege did: what was taken and which buildings were damaged. */
export interface SiegeLoss {
  plunder: WalletChanges;
  damaged: string[];
  debuffUntil: string;
  shieldUntil: string;
}

/** The plunder of a lost siege: the plunder share of what is stored, in whole units, rounded down. */
export function siegePlunder(stored: Amounts, rules: Pick<SiegeRules, "plunderShare">): WalletChanges {
  const plunder: WalletChanges = {};
  for (const [resource, amount] of Object.entries(stored) as Array<[ResourceId, number]>) {
    const taken = Math.floor((amount ?? 0) * rules.plunderShare);
    if (taken > 0) plunder[resource] = taken;
  }
  return plunder;
}
