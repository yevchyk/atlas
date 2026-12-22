import type { FieldMap, FieldScenario } from "@atlas/shared";
import { useMemo, useState } from "react";
import { Barracks } from "./Barracks";
import { loadMap, type OwnFighter, type Roster, roster, scenarios } from "./data";
import { FieldBattle } from "./FieldBattle";
import { Forge } from "./forge/Forge";
import { Icon } from "./icons";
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
  seed: number;
}

const pages = { battles: "Битви", army: "Військо", forge: "Кузня" } as const;
type Page = keyof typeof pages;

/**
 * The door to the big battles: ready scenarios with any two armies, and where fighters come from.
 * The forge is only for those who run the game: players never assemble fighters themselves.
 */
export function BattleHall({ admin = false, onLeave }: { admin?: boolean; onLeave?: () => void }) {
  const [page, setPage] = useState<Page>("battles");
  // The forge changes the list of fighters, so it is read anew on every page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `page` is the reason to read again
  const known = useMemo(() => roster(), [page]);
  const [pick, setPick] = useState(scenarios[0]?.id ?? "");
  const [armies, setArmies] = useState<Partial<Record<SideId, string[]>>>({});
  const [editing, setEditing] = useState<SideId | null>(null);
  const [running, setRunning] = useState<Running | null>(null);
  const [trouble, setTrouble] = useState(false);
  // The Lab has a heading of its own around this screen.
  const Title = onLeave ? "h2" : "h1";
  const scenario = scenarios.find((s) => s.id === pick);
  if (!scenario) return null;

  const troopsOf = (side: SideId) => armies[side] ?? scenario[side].squads.map((s) => s.troop);

  const go = async () => {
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
      setRunning({
        map,
        scenario: { ...scenario, attacker: withArmy("attacker"), defender: withArmy("defender") },
        roster: known,
        seed: Math.floor(Math.random() * 1e9),
      });
    } catch {
      setTrouble(true);
    }
  };

  if (running) {
    return (
      <FieldBattle
        key={running.seed}
        {...running}
        onLeave={() => setRunning(null)}
        onAgain={() => setRunning({ ...running, seed: running.seed + 1 })}
      />
    );
  }

  /** A fighter fresh from the forge stands in the first line of the first battle, against the usual enemy. */
  const tryOut = async (fighter: OwnFighter) => {
    const field = scenarios.find((s) => s.id === "basiv-kut-meadow") ?? scenario;
    const now = roster([fighter]);
    const line = [fighter.recipe.id, "kozak", fighter.recipe.id, "strilets"];
    setRunning({
      map: await loadMap(field.map),
      scenario: {
        ...field,
        [field.player]: { ...field[field.player], squads: line.map((troop) => ({ troop })) },
        [field.player === "attacker" ? "defender" : "attacker"]: {
          ...field[field.player === "attacker" ? "defender" : "attacker"],
          squads: ["druzhynnyk", "vytiaz", "luchnytsia", "polianytsia"].map((troop) => ({ troop })),
        },
      },
      roster: now,
      seed: Math.floor(Math.random() * 1e9),
    });
  };

  const edit = (side: SideId, next: string[]) => setArmies((a) => ({ ...a, [side]: next }));

  return (
    <div className="fb fb-hall">
      <header>
        {onLeave && (
          <button type="button" className="fb-round" onClick={onLeave} aria-label="Назад">
            <Icon name="back" />
          </button>
        )}
        <Title className="fb-hall-title">{onLeave ? pages[page] : "Атлас"}</Title>
        <nav className="fb-tabs">
          {(Object.keys(pages) as Page[])
            .filter((p) => p !== "forge" || admin)
            .map((p) => (
              <button key={p} type="button" className={p === page ? "on" : ""} onClick={() => setPage(p)}>
                {pages[p]}
              </button>
            ))}
        </nav>
      </header>
      {page === "army" && (
        <div className="fb-hall-body">
          <Barracks known={known} />
        </div>
      )}
      {page === "forge" && (
        <div className="fb-hall-forge">
          <Forge onTry={(f) => tryOut(f).catch(() => setTrouble(true))} />
        </div>
      )}
      {page !== "battles" ? null : (
        <>
          <div className="fb-hall-body">
            <div className="fb-scenarios" role="radiogroup" aria-label="Битва">
              {scenarios.map((s) => (
                // biome-ignore lint/a11y/useSemanticElements: a card with a picture is chosen, not a dot
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={s.id === pick}
                  className={s.id === pick ? "on" : ""}
                  onClick={() => {
                    setPick(s.id);
                    setArmies({});
                    setEditing(null);
                  }}
                >
                  <span className="fb-scenario-faces">
                    {[
                      s[s.player].squads.find((q) => q.hero) ?? s[s.player].squads[0],
                      s[s.player === "attacker" ? "defender" : "attacker"].squads.at(-1),
                    ].map((q, i) => {
                      const url = q && known.portraits[q.hero?.model ?? q.troop];
                      return url ? <img key={i === 0 ? "own" : "foe"} src={url} alt="" /> : null;
                    })}
                  </span>
                  <b>{s.name}</b>
                  <small>{s.about}</small>
                </button>
              ))}
            </div>
            {([scenario.player, scenario.player === "attacker" ? "defender" : "attacker"] as const).map((side, i) => {
              const list = troopsOf(side);
              return (
                <section key={side} className="fb-army">
                  <div className="fb-army-head">
                    <h2>
                      {i === 0 ? "Твоє військо" : "Ворог"}: {scenario[side].name}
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
            {trouble && <p role="alert">Поле не завантажилось. Перевір зв'язок і спробуй ще раз.</p>}
          </div>
          <footer>
            <small>Карта: © OpenStreetMap contributors, Overture Maps Foundation (ODbL)</small>
            <button type="button" className="fb-main" onClick={go}>
              На поле
            </button>
          </footer>
        </>
      )}
    </div>
  );
}

function Mini(p: { id: string; known: Roster; mark: "plus" | "minus" | null; named?: boolean; onTap: () => void }) {
  const troop = p.known.troops[p.id];
  const url = p.known.portraits[p.id];
  if (!troop) return null;
  return (
    <button type="button" className="fb-card" onClick={p.onTap} aria-label={troop.name}>
      {url ? (
        <img src={url} alt="" draggable={false} loading="lazy" />
      ) : (
        <span className="fb-card-blank">{troop.name}</span>
      )}
      <span className="fb-card-class">
        <Icon name={troop.class} size={14} />
      </span>
      {p.mark && (
        <span className="fb-card-hero">
          <Icon name={p.mark} size={12} />
        </span>
      )}
      <span className="fb-card-foot">{p.named ? <small>{troop.name}</small> : <b>{troop.count}</b>}</span>
    </button>
  );
}
