import type { Campaign } from "../content/campaign";
import type { TroopWilds } from "../content/dwellings";
import type { FieldScenario, Troop } from "../content/field";
import type { Terrain } from "../content/schemas";
import { createRng, pickWeighted, seedFromString } from "../random/rng";
import { enemyOfWorth, troopWorth } from "./army";

export type LairLevel = Campaign["lair"]["levels"][number];

export const lairLevel = (rules: Campaign["lair"], level: number): LairLevel =>
  rules.levels[Math.min(rules.levels.length, Math.max(1, level)) - 1] as LairLevel;

export interface LairArmy {
  /** The boss, if there is one. */
  name: string;
  squads: FieldScenario["attacker"]["squads"];
  worth: number;
}

/** Who holds a lair: always the same for one lair, beasts of its terrain, stronger with its level. */
export function lairArmy(
  lair: { id: string; level: number; terrain: Terrain },
  troops: Record<string, Troop>,
  wilds: TroopWilds,
  rules: Campaign["lair"],
): LairArmy {
  const rng = createRng(seedFromString(`big-lair:${lair.id}`));
  const pool = (wilds.byTerrain[lair.terrain] ?? []).filter((w) => troops[w.troop]);
  const order: Array<{ troop: string }> = [];
  while (pool.length > 0) {
    const next = pickWeighted(
      rng,
      pool.map((w) => w.weight),
    );
    order.push({ troop: (pool.splice(next, 1)[0] as (typeof pool)[number]).troop });
  }
  const level = lairLevel(rules, lair.level);
  const squads = enemyOfWorth(order, troops, level.worth);
  const boss = level.boss ? rules.bosses[lair.terrain] : undefined;
  if (boss) {
    // A boss leads the largest crowd: a lone giant needs no leader.
    const lead = squads.reduce((best, s, i) => ((s.count ?? 1) > (squads[best]?.count ?? 1) ? i : best), 0);
    const led = squads[lead];
    if (led) squads[lead] = { ...led, hero: { id: "boss", ...boss } };
  }
  return {
    name: boss?.name ?? "Звірі",
    squads,
    worth: Math.round(
      squads.reduce((sum, s) => {
        const troop = troops[s.troop];
        return troop ? sum + troopWorth(troop, s.count) : sum;
      }, 0),
    ),
  };
}
