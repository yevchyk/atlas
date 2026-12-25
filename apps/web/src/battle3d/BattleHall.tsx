import type { FieldMap, FieldScenario } from "@atlas/shared";
import { useMemo, useState } from "react";
import { Alarm } from "../ui/Alarm";
import { Sheet } from "../ui/Sheet";
import { Barracks } from "./Barracks";
import { DemoCastle } from "./castle/DemoCastle";
import { loadMap, type OwnFighter, type Roster, roster, scenarios } from "./data";
import { FieldBattle } from "./FieldBattle";
import { Forge } from "./forge/Forge";
import { LocalFieldGame } from "./game";
import { HallHead, type Page } from "./HallHead";
import { Mini } from "./Mini";
import { mapSource } from "./online/NewBattle";
import { FirstBattle } from "./school/FirstBattle";
import { FirstCard } from "./school/FirstCard";
import { Fields, Head } from "./Table";
import { facesOf, Versus } from "./Versus";
import "./battle3d.css";

type SideId = "attacker" | "defender";
const most = 12;

/** Rough worth of a squad, only to show the player which army is heavier. */
function worth(r: Roster, id: string): number {
  const t = r.troops[id];
  return t ? Math.round(Math.sqrt(t.count * t.hp * t.count ** 0.5 * t.power) * (1 + t.defense * 0.04)) : 0;
}

interface Running {
  map: FieldMap;
  scenario: FieldScenario;
  roster: Roster;
  game: LocalFieldGame;
}

const run = (map: FieldMap, scenario: FieldScenario, known: Roster): Running => ({
  map,
  scenario,
  roster: known,
  game: new LocalFieldGame(map, scenario, known.context, Math.floor(Math.random() * 1e9)),
});

/** A fighter fresh from the forge stands in the first line of the first battle, against the usual enemy. */
export function tryOutScenario(fighter: OwnFighter): FieldScenario {
  const field = scenarios.find((s) => s.id === "basiv-kut-meadow") ?? (scenarios[0] as FieldScenario);
  const foe = field.player === "attacker" ? "defender" : "attacker";
  const line = [fighter.recipe.id, "kozak", fighter.recipe.id, "strilets"];
  const enemies = ["druzhynnyk", "vytiaz", "luchnytsia", "polianytsia"];
  return {
    ...field,
    [field.player]: { ...field[field.player], squads: line.map((troop) => ({ troop })) },
    [foe]: { ...field[foe], squads: enemies.map((troop) => ({ troop })) },
  };
}

/**
 * The door to the big battles: ready scenarios with any two armies, and where fighters come from.
 * The forge is only for those who run the game: players never assemble fighters themselves.
 */
export function BattleHall({
  admin = false,
  startWithFirst = false,
  onLeave,
}: {
  admin?: boolean;
  /** Straight into the first battle. */
  startWithFirst?: boolean;
  onLeave?: () => void;
}) {
  const [page, setPage] = useState<Page>("battles");
  // The forge changes the list of fighters, so it is read anew on every page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `page` is the reason to read again
  const known = useMemo(() => roster(), [page]);
  const [pick, setPick] = useState<string | null>(null);
  const [armies, setArmies] = useState<Partial<Record<SideId, string[]>>>({});
  const [running, setRunning] = useState<Running | null>(null);
  const [trouble, setTrouble] = useState(false);
  const [first, setFirst] = useState(startWithFirst);
  const scenario = scenarios.find((s) => s.id === pick);

  const go = async (scenario: FieldScenario) => {
    try {
      const map = await loadMap(scenario.map);
      const withArmy = (side: SideId): FieldScenario["attacker"] => {
        const own = armies[side];
        if (!own) return scenario[side];
        // The hero of the scenario leads the first squad that can be led.
        const hero = scenario[side].squads.find((s) => s.hero)?.hero;
        const lead = Math.max(
          0,
          own.findIndex((id) => (known.troops[id]?.count ?? 1) > 5),
        );
        return { ...scenario[side], squads: own.map((troop, i) => (hero && i === lead ? { troop, hero } : { troop })) };
      };
      setRunning(run(map, { ...scenario, attacker: withArmy("attacker"), defender: withArmy("defender") }, known));
    } catch {
      setTrouble(true);
    }
  };

  const choose = (id: string) => {
    setPick(id);
    setArmies({});
  };
  if (first) return <FirstBattle known={known} next="До битв" onLeave={() => setFirst(false)} />;
  if (running) {
    return (
      <FieldBattle
        key={running.game.id}
        {...running}
        onLeave={() => setRunning(null)}
        onAgain={() => setRunning(run(running.map, running.scenario, running.roster))}
      />
    );
  }

  const tryOut = async (fighter: OwnFighter) => {
    const field = tryOutScenario(fighter);
    setRunning(run(await loadMap(field.map), field, roster([fighter])));
  };

  return (
    <div className="fb fb-hall">
      <HallHead page={page} admin={admin} onPage={setPage} onLeave={onLeave} />
      {page === "army" && <Barracks known={known} onBattles={() => setPage("battles")} />}
      {page === "castle" && <DemoCastle known={known} onDrill={(map, siege) => setRunning(run(map, siege, known))} />}
      {page === "forge" && (
        <div className="fb-hall-forge">
          <Forge onTry={(f) => tryOut(f).catch(() => setTrouble(true))} />
        </div>
      )}
      {page !== "battles" ? null : (
        <>
          <div className="fb-hall-body bt">
            <div className="bt-deck">
              <article className="bare">
                {scenarios[0] && <Head over="Наступний бій" name={scenarios[0].name} />}
              </article>
            </div>
            <Fields onPick={choose}>
              <FirstCard onStart={() => setFirst(true)} />
            </Fields>
            {trouble && <Alarm text="Поле не завантажилось. Перевір зв'язок і спробуй ще раз." />}
            <small className="fb-source">{mapSource}</small>
          </div>
          <footer className="cp-keys">
            <button type="button" className="fb-main wide" onClick={() => choose(scenarios[0]?.id ?? "")}>
              Зібрати військо
            </button>
          </footer>
          {scenario && (
            <Planned
              key={scenario.id}
              scenario={scenario}
              known={known}
              armies={armies}
              onArmy={(side, next) => setArmies((a) => ({ ...a, [side]: next }))}
              onGo={() => go(scenario)}
              onClose={() => setPick(null)}
            />
          )}
        </>
      )}
    </div>
  );
}

/** A ready battle before it begins: both armies can be changed. */
function Planned(p: {
  scenario: FieldScenario;
  known: Roster;
  armies: Partial<Record<SideId, string[]>>;
  onArmy: (side: SideId, next: string[]) => void;
  onGo: () => void;
  onClose: () => void;
}) {
  const { scenario, known, armies, onArmy: edit } = p;
  const [editing, setEditing] = useState<SideId | null>(null);
  const troopsOf = (side: SideId) => armies[side] ?? scenario[side].squads.map((s) => s.troop);
  const [mine, foe] = facesOf(scenario, known);
  return (
    <Sheet
      title={scenario.name}
      art={<Versus {...(mine ? { own: mine } : {})} {...(foe ? { foe } : {})} />}
      actions={
        <button type="button" className="fb-main wide" onClick={p.onGo}>
          На поле
        </button>
      }
      onClose={p.onClose}
    >
      <p>{scenario.about}</p>
      {([scenario.player, scenario.player === "attacker" ? "defender" : "attacker"] as const).map((side, i) => {
        const list = troopsOf(side);
        return (
          <section key={side} className="fb-army">
            <div className="fb-army-head">
              <h2>
                {i === 0 ? "Твої" : "Ворог"}: {scenario[side].name}
              </h2>
              <span>сила {list.reduce((sum, id) => sum + worth(known, id), 0)}</span>
              <button type="button" onClick={() => setEditing(editing === side ? null : side)}>
                {editing === side ? "Готово" : "Змінити"}
              </button>
            </div>
            <div className="fb-cards">
              {list.map((id, k) => (
                <Mini
                  // biome-ignore lint/suspicious/noArrayIndexKey: the same troop may stand in the list twice
                  key={`${id}-${k}`}
                  id={id}
                  known={known}
                  mark={editing === side ? "minus" : null}
                  onTap={() =>
                    editing === side &&
                    list.length > 1 &&
                    edit(
                      side,
                      list.filter((_, j) => j !== k),
                    )
                  }
                />
              ))}
            </div>
            {editing === side && (
              <div className="fb-pool">
                {Object.keys(known.troops).map((id) => (
                  <Mini
                    key={id}
                    id={id}
                    known={known}
                    mark="plus"
                    named
                    onTap={() => list.length < most && edit(side, [...list, id])}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </Sheet>
  );
}
