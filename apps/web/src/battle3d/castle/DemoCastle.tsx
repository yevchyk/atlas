import {
  castleGround,
  type FortPlan,
  type FortView,
  militiaOf,
  type NightPlan,
  prepareField,
  readyFort,
  scenarioMap,
  shutByWater,
  walkersFrom,
} from "@atlas/battle/field";
import { type Army, crowdOf, type FieldMap, type FieldScenario, hordeOf, nextNight } from "@atlas/shared";
import { useEffect, useMemo, useState } from "react";
import { loadMap, nightRules, type Roster, fortRules as rules } from "../data";
import { FortEditor } from "./FortEditor";

const storageKey = "atlas.fort";
const townHall = 3;
const masonry = 3;
const nation = "volnytsia";
/** Somebody to put on the walls: the demo has no army of its own. */
const home: Army = { kozak: 80, strilets: 72, vershnyk: 20, kharakternyk: 12, mavka: 12 };

/** Tonight's horde as it would come to a castle that has held a few nights already. */
function demoNight({ troops }: Roster, wave = 14): NightPlan {
  const night = nextNight(Date.now(), nightRules);
  const { squads } = crowdOf(night, wave, nightRules, troops);
  return {
    strikesAt: new Date(night.strikesAt).toISOString(),
    horde: { ...hordeOf(night, nightRules), squads: squads.map(({ troop, count = 1 }) => ({ troop, count })) },
    format: nightRules.format,
    worth: 0,
    wave,
    own: 0,
    odds: { held: 0, tries: nightRules.rehearsals },
    held: wave,
    loot: {},
    staysIn: 1,
  };
}

function loadPlan(): FortPlan {
  const blank: FortPlan = { pieces: [], garrison: [{ troop: "kozak", count: 40 }], doctrine: "defensive" };
  try {
    return { ...blank, ...(JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<FortPlan>) };
  } catch {
    return blank;
  }
}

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
  const night = useMemo(() => demoNight(known), [known]);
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
          ...ground,
          map: { ...map, zones: ground.zones },
          townHall,
          masonry,
          ready: readyFort(grid, ground.castle, walkersFrom(ground), rules, masonry),
          militia: militiaOf(nation, townHall, rules, known.troops, shutByWater(ground.ways, ground.side)),
          bands: [],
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
      night={night}
      onSave={save}
      onRepair={() => undefined}
      onDrill={(plan, trial) => {
        save(plan);
        onDrill(fort.map, trial);
      }}
    />
  );
}
