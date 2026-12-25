import {
  drillScenario,
  type FortPlan,
  type FortView,
  type NightPlan,
  nightScenario,
  presentGarrison,
} from "@atlas/battle/field";
import type { Army, FieldScenario } from "@atlas/shared";
import { type Roster, fortRules as rules, scenarios } from "../data";

/** Those who come to try the walls when no night is near. */
const horde = (): FieldScenario["attacker"] => {
  const siege = scenarios.find((s) => s.player === "defender");
  if (!siege) throw new Error("no siege among the scenarios");
  return siege.attacker;
};

/** The walls as they are drawn now against those who come tonight, or against a horde that only trains. */
export function trialOf(
  fort: FortView,
  plan: FortPlan,
  { known, home, night }: { known: Roster; home: Army; night: NightPlan | null },
): FieldScenario {
  const hold = {
    ...fort,
    ...plan,
    // Who is out at a battle cannot stand on the walls.
    garrison: presentGarrison(plan.garrison, home).squads,
    mapId: fort.map.id,
    zones: fort.map.zones,
  };
  return night
    ? nightScenario(hold, night.horde, night.format, rules)
    : drillScenario(hold, fort.townHall, horde(), rules, known.troops);
}
