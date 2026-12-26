import {
  drillScenario,
  type FortPlan,
  type FortView,
  type NightPlan,
  nightScenario,
  presentGarrison,
} from "@atlas/battle/field";
import { type Army, crowdOf, type FieldScenario, hordeOf, lastNight, nightsLater } from "@atlas/shared";
import { nightRules, type Roster, fortRules as rules, scenarios } from "../data";

/** Those who come to try the walls when no night is near. */
const horde = (): FieldScenario["attacker"] => {
  const siege = scenarios.find((s) => s.player === "defender" && s.castle);
  if (!siege) throw new Error("no siege among the scenarios");
  return siege.attacker;
};

interface Around {
  known: Roster;
  home: Army;
  night: NightPlan | null;
}

const holdOf = (fort: FortView, plan: FortPlan, home: Army) => ({
  ...fort,
  ...plan,
  // Who is out at a battle cannot stand on the walls.
  garrison: presentGarrison(plan.garrison, home).squads,
  mapId: fort.map.id,
  zones: fort.map.zones,
});

/** The walls as they are drawn now against those who come tonight, or against a horde that only trains. */
export function trialOf(fort: FortView, plan: FortPlan, { known, home, night }: Around): FieldScenario {
  const hold = holdOf(fort, plan, home);
  return night
    ? nightScenario(hold, night.horde, night.format, rules)
    : drillScenario(hold, fort.townHall, horde(), rules, known.troops);
}

const tonightOf = (night: NightPlan) => lastNight(Date.parse(night.strikesAt), nightRules);

/** Who comes on each of so many nights, tonight first. */
export const hordesAhead = (night: NightPlan, nights: number): string[] =>
  Array.from({ length: nights }, (_, i) => hordeOf(nightsLater(tonightOf(night), i, nightRules), nightRules).id);

/** The nights after tonight at the same walls: every horde is stronger than the one before it. */
export function laterNights(
  fort: FortView,
  plan: FortPlan,
  { known, home, night }: Around,
  nights: number,
): FieldScenario[] {
  if (!night) return [];
  const hold = holdOf(fort, plan, home);
  const tonight = tonightOf(night);
  return Array.from({ length: nights }, (_, i) => {
    const crowd = crowdOf(nightsLater(tonight, i + 1, nightRules), night.wave + i + 1, nightRules, known.troops);
    return nightScenario(hold, crowd, night.format, rules);
  });
}
