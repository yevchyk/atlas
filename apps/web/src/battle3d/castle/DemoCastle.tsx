import {
  castleGround,
  drillScenario,
  type FortPlan,
  type FortView,
  militiaOf,
  type NightPlan,
  nightScenario,
  prepareField,
  readyFort,
  scenarioMap,
} from "@atlas/battle/field";
import type { Army, FieldMap, FieldScenario } from "@atlas/shared";
import { useEffect, useState } from "react";
import { loadMap, type Roster, fortRules as rules, scenarios } from "../data";
import { FortEditor } from "./FortEditor";

const storageKey = "atlas.fort";
const townHall = 3;
const nation = "volnytsia";
/** Somebody to put on the walls: the demo has no army of its own. */
const home: Army = { kozak: 80, strilets: 72, vershnyk: 20, kharakternyk: 12, mavka: 12 };

function loadPlan(): FortPlan {
  const blank: FortPlan = { pieces: [], garrison: [{ troop: "kozak", count: 40 }], doctrine: "defensive" };
  try {
    return { ...blank, ...(JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<FortPlan>) };
  } catch {
    return blank;
  }
}

/** Those who come to try the walls. */
const horde = (): FieldScenario["attacker"] => {
  const siege = scenarios.find((s) => s.player === "defender");
  if (!siege) throw new Error("no siege among the scenarios");
  return siege.attacker;
};

export function drillOf(fort: FortView, plan: FortPlan, known: Roster): FieldScenario {
  return drillScenario(holdOf(fort, plan), fort.townHall, horde(), rules, known.troops);
}

const holdOf = (fort: FortView, plan: FortPlan) => ({
  ...fort,
  ...plan,
  mapId: fort.map.id,
  zones: fort.map.zones,
});

/** The walls as they are drawn now against those who come tonight. */
export const rehearsalOf = (fort: FortView, plan: FortPlan, { horde, format }: NightPlan): FieldScenario =>
  nightScenario(holdOf(fort, plan), horde, format, rules);

/** A castle on a field of the game's content, kept on this device: for the Lab and the demo. */
export function DemoCastle({
  known,
  onDrill,
}: {
  known: Roster;
  onDrill: (map: FieldMap, scenario: FieldScenario) => void;
}) {
  const [fort, setFort] = useState<FortView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadMap("basiv-kut")
      .then((map) => {
        const ground = castleGround(map, { x: map.size / 2, y: map.size / 2 }, rules);
        if (!ground) throw new Error("no room for a castle");
        const grid = prepareField(scenarioMap(map, ground));
        setFort({
          castleId: "demo",
          owner: "Твій замок",
          nation,
          map: { ...map, zones: ground.zones },
          castle: ground.castle,
          townHall,
          ready: readyFort(grid, ground.castle, ground.zones.attacker, rules, townHall),
          militia: militiaOf(nation, townHall, rules, known.troops),
          besieged: false,
          ...loadPlan(),
        });
      })
      .catch(() => setFailed(true));
  }, [known]);

  if (!fort) {
    return (
      <div className="fb-hall-body">
        <p>{failed ? "План не завантажився. Перевір зв'язок і спробуй ще раз." : "Міряємо двір довкола замку…"}</p>
      </div>
    );
  }
  const save = (plan: FortPlan) => {
    setFort({ ...fort, ...plan });
    try {
      localStorage.setItem(storageKey, JSON.stringify(plan));
    } catch {
      // Without storage the plan lives as long as the page.
    }
  };
  return (
    <FortEditor
      fort={fort}
      known={known}
      home={home}
      busy={false}
      said={null}
      money={false}
      onSave={save}
      onRepair={() => undefined}
      onDrill={(plan) => {
        save(plan);
        onDrill(fort.map, drillOf(fort, plan, known));
      }}
    />
  );
}
