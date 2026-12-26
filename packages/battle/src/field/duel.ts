import {
  type Army,
  type DuelRules,
  enemyOfWorth,
  type FieldMap,
  type FieldScenario,
  type PlayerNation,
  type Troop,
} from "@atlas/shared";
import type { FieldScenarioSquads, NamedSquads } from "./api";
import { findZones } from "./ground";
import type { Point } from "./math";
import { scenarioMap } from "./scenario";

/** A friendly battle: a copy of a neighbour's army comes out to meet a guest beside the neighbour's town hall. */
export const duelId = "duel";

/**
 * Who comes out, in this order: squads with a name, then one squad of every other kind the neighbour has at home;
 * the kinds whose one fighter is worth most first. How many fighters are in each is up to the strength of the guest.
 */
export function champions(army: Army, bands: NamedSquads, troops: Record<string, Troop>): FieldScenarioSquads {
  const worth = (id: string): number => (troops[id] ? troops[id].points / troops[id].count : 0);
  const strongest = (a: { troop: string }, b: { troop: string }) =>
    worth(b.troop) - worth(a.troop) || (a.troop < b.troop ? -1 : 1);
  const named = bands.filter((b) => troops[b.troop]).sort(strongest);
  const others = Object.entries(army)
    .filter(([troop, count]) => count > 0 && troops[troop] && !named.some((b) => b.troop === troop))
    .map(([troop]) => ({ troop }))
    .sort(strongest);
  return [...named.map(({ troop, band }) => ({ troop, band })), ...others];
}

/** Those who come out, and the town hall that looks on. */
export interface Hosts {
  name: string;
  nation: PlayerNation;
  /** Level of the town hall. */
  hall: number;
  castle: Point & { size: number };
  champions: FieldScenarioSquads;
}

/** The battle on the streets by the neighbour's castle: open ground, two lines, and nobody's walls. */
export function duelScenario(
  map: FieldMap,
  hosts: Hosts,
  guest: { name: string; worth: number },
  rules: DuelRules,
  troops: Record<string, Troop>,
): FieldScenario {
  const castle = { ...hosts.castle, nation: hosts.nation, hall: hosts.hall, aside: true as const };
  const ground = scenarioMap(map, { castle });
  // Where there is no room to stand close to each other, they stand as anywhere else.
  const zones = findZones(ground, rules.edge) ?? findZones(ground) ?? map.zones;
  return {
    id: duelId,
    name: `Герць: ${hosts.name}`,
    about: "Виходять порівну, і після бою всі встають.",
    map: map.id,
    format: rules.format,
    foeShare: 100,
    player: "attacker",
    castle,
    zones,
    attacker: { name: guest.name, doctrine: "defensive", squads: [] },
    defender: {
      name: hosts.name,
      doctrine: "aggressive",
      squads: enemyOfWorth(hosts.champions, troops, (guest.worth * rules.even) / 100),
    },
    structures: [],
  };
}
