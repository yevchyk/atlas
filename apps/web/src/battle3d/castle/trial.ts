import { drillScenario, type FortPlan, type FortView, type NightPlan, nightScenario } from "@atlas/battle/field";
import { type CastleSide, crowdOf, type FieldScenario, lastNight, nightsLater } from "@atlas/shared";
import { nightRules, type Roster, fortRules as rules, scenarios } from "../data";

/** Those who come to try the walls when no night is near. */
const horde = (): FieldScenario["attacker"] => {
  const siege = scenarios.find((s) => s.player === "defender" && s.castle);
  if (!siege) throw new Error("no siege among the scenarios");
  return siege.attacker;
};

interface Around {
  known: Roster;
  /** Those who stand in the castle now. */
  garrison: FortView["garrison"];
  night: NightPlan | null;
  /** The side they come from; the usual one when it is not said. */
  from?: CastleSide;
}

const holdOf = (fort: FortView, plan: FortPlan, garrison: FortView["garrison"], from = fort.side) => ({
  ...fort,
  ...plan,
  garrison,
  mapId: fort.map.id,
  zones: fort.fronts[from] ?? fort.map.zones,
});

/** The walls as they are drawn now against those who come tonight, or against a horde that only trains. */
export function trialOf(fort: FortView, plan: FortPlan, { known, garrison, night, from }: Around): FieldScenario {
  const hold = holdOf(fort, plan, garrison, from);
  return night
    ? nightScenario(hold, night.horde, night.format, rules)
    : drillScenario(hold, fort.townHall, horde(), rules, known.troops);
}

/** The nights after tonight at the same walls: every horde is stronger than the one before it. */
export function laterNights(
  fort: FortView,
  plan: FortPlan,
  { known, garrison, night }: Around,
  nights: number,
): FieldScenario[] {
  if (!night) return [];
  const hold = holdOf(fort, plan, garrison);
  const tonight = lastNight(Date.parse(night.strikesAt), nightRules);
  return Array.from({ length: nights }, (_, i) => {
    const crowd = crowdOf(nightsLater(tonight, i + 1, nightRules), night.wave + i + 1, nightRules, known.troops);
    return nightScenario(hold, crowd, night.format, rules);
  });
}
