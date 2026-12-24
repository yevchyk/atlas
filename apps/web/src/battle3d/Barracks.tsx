import {
  type Army,
  addToArmy,
  type BandView,
  type DwellingState,
  type DwellingView,
  dwellingStock,
  type FallenBand,
  type PlayerNation,
  raiseDwelling,
  type TroopSources,
  takeFromDwelling,
  terrainIds,
} from "@atlas/shared";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { HouseTile } from "../ui/HouseTile";
import { Tabs } from "../ui/Tabs";
import { Bands } from "./Bands";
import { BigCard } from "./BigCard";
import { DwellingSheet, readyIn } from "./DwellingSheet";
import { loadFighters, type Roster, sources } from "./data";
import { Icon } from "./icons";
import { buildingOf } from "./portraits";
import { sampleBands, sampleFallen } from "./sample";
import { nations, terrains } from "./words";

const storageKey = "atlas.barracks";
const hour = 3_600_000;
const playerNations = ["volnytsia", "kniazivstvo", "zona"] as const satisfies readonly PlayerNation[];

interface Saved {
  nation: PlayerNation;
  built: Record<string, DwellingState>;
  /** Fighters who live in the barracks, by troop. */
  own: Army;
  /** Time skipped for the try-out, milliseconds. */
  ahead: number;
}

const blank: Saved = { nation: "volnytsia", built: {}, own: {}, ahead: 0 };

function load(): Saved {
  try {
    return { ...blank, ...(JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<Saved>) };
  } catch {
    return blank;
  }
}

interface BarracksProps {
  known: Roster;
  from: TroopSources;
  nation: PlayerNation | null;
  /** The nation can still be changed. */
  canChange: boolean;
  army: Army;
  /** Fighters who are at battles now. */
  away?: Army;
  dwellings: readonly DwellingView[];
  /** Squads with a name, and those that are no more. */
  bands: readonly BandView[];
  fallen: readonly FallenBand[];
  onBreakUp?: (id: string) => void;
  /** A request is on its way. */
  busy?: boolean;
  /** Next to the heading of the buildings. */
  tool?: ReactNode;
  /** Who waits around the player right now. */
  nearby?: ReactNode;
  onNation: (nation: PlayerNation) => void;
  onRaise: (id: string, level: number) => void;
  onTake: (id: string) => void;
}

const pages = { squads: "Загони", buildings: "Будівлі", beasts: "Бестіарій" } as const;
type Page = keyof typeof pages;

/** How a player gets fighters: buildings of the own nation send them little by little, others are met on the map. */
export function BarracksView(p: BarracksProps) {
  const { known, from } = p;
  const army = Object.entries(p.army).filter(([id, n]) => n > 0 && known.troops[id]);
  const away = Object.entries(p.away ?? {}).filter(([id, n]) => n > 0 && known.troops[id]);
  /** The card on the whole screen and those it lies among. */
  const [open, setOpen] = useState<{ id: string; among: readonly string[] } | null>(null);
  const look = (among: readonly string[]) => (id: string) => setOpen({ id, among });
  const [page, setPage] = useState<Page>("squads");
  /** Fighters who have come to the buildings and wait to be taken. */
  const waiting = p.dwellings.reduce((sum, d) => sum + readyIn(d), 0);
  /** The building whose doors are open. */
  const [house, setHouse] = useState<string | null>(null);
  const inside = from.dwellings.find((d) => d.id === house);
  const within = p.dwellings.find((d) => d.id === house);
  return (
    <div className="fb-barracks">
      {p.nation === null && (
        <section>
          <h2>Обери фракцію</h2>
          <p className="fb-hint">Вона дасть перше військо й свої будівлі. Змінити можна, доки нічого не збудовано.</p>
        </section>
      )}
      {(p.canChange || p.nation === null) && (
        <div className="fb-segment" role="radiogroup" aria-label="Твоя фракція">
          {playerNations.map((n) => (
            // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={n === p.nation}
              className={n === p.nation ? "on" : ""}
              disabled={p.busy}
              onClick={() => p.onNation(n)}
            >
              {nations[n]}
            </button>
          ))}
        </div>
      )}

      {p.nation !== null && (
        <Tabs label="Військо" tabs={pages} at={page} badges={{ buildings: waiting }} onGo={setPage} />
      )}
      {p.nation !== null && page === "squads" && (
        <Bands bands={p.bands} fallen={p.fallen} known={known} busy={p.busy} onBreakUp={p.onBreakUp} />
      )}
      {page === "squads" && army.length > 0 && (
        <section>
          <h2>У казармі</h2>
          <div className="fb-cards fb-rank">
            {army.map(([id, n]) => (
              <Fighter key={id} id={id} known={known} foot={`${n}`} onOpen={look(army.map(([a]) => a))} />
            ))}
          </div>
        </section>
      )}
      {page === "squads" && away.length > 0 && (
        <section>
          <h2>У битвах</h2>
          <div className="fb-cards fb-rank">
            {away.map(([id, n]) => (
              <Fighter key={id} id={id} known={known} foot={`${n}`} onOpen={look(away.map(([a]) => a))} />
            ))}
          </div>
        </section>
      )}
      {page === "squads" && p.nearby}

      {(page === "buildings" || p.nation === null) && p.dwellings.length > 0 && (
        <section>
          <div className="fb-army-head">
            <h2>Будівлі фракції</h2>
            <span />
            {p.tool}
          </div>
          <div className="ui-houses">
            {p.dwellings.map((d) => {
              const about = from.dwellings.find((x) => x.id === d.id);
              if (!about) return null;
              const [ready, most] = [readyIn(d), d.stock.reduce((sum, s) => sum + s.most, 0)];
              return (
                <HouseTile
                  key={d.id}
                  name={about.name}
                  picture={buildingOf(d.id)}
                  level={d.level}
                  most={about.cost.length}
                  ready={ready}
                  now={
                    d.level > 0
                      ? about.fighters
                          .filter((f) => (f.perDay[d.level - 1] ?? 0) > 0)
                          .map((f) => known.troops[f.troop]?.name)
                          .join(", ")
                      : d.open
                        ? "Можна збудувати"
                        : "Потрібна картка"
                  }
                  part={d.level > 0 && most > 0 ? ready / most : null}
                  onOpen={() => setHouse(d.id)}
                />
              );
            })}
          </div>
          {inside && within && (
            <DwellingSheet
              about={inside}
              state={within}
              known={known}
              busy={p.busy}
              onRaise={p.onRaise}
              onTake={p.onTake}
              onFighter={look(inside.fighters.map((f) => f.troop))}
              onClose={() => setHouse(null)}
            />
          )}
        </section>
      )}

      {page === "beasts" && (
        <section>
          <h2>Кого зустрінеш на мапі</h2>
          <div className="fb-wilds">
            {terrainIds.map((t) => (
              <div key={t}>
                <h3>{terrains[t].replace(/^./, (c) => c.toUpperCase())}</h3>
                <div className="fb-cards">
                  {(from.wilds.byTerrain[t] ?? []).map((w) => (
                    <Fighter
                      key={w.troop}
                      id={w.troop}
                      known={known}
                      foot={w.joins[0] === w.joins[1] ? `+${w.joins[0]}` : `${w.joins[0]}–${w.joins[1]}`}
                      onOpen={look((from.wilds.byTerrain[t] ?? []).map((x) => x.troop))}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {open && (
        <BigCard {...open} known={known} onTurn={(id) => setOpen({ ...open, id })} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/** A try-out of the barracks on this device: the Lab and the demo. Buildings cost nothing here. */
export function Barracks({ known }: { known: Roster }) {
  const [state, setState] = useState<Saved>(load);
  const [clock, setClock] = useState(() => Date.now());
  const now = clock + state.ahead;
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // A private window keeps nothing; the screen still works until it is closed.
    }
  }, [state]);

  const from = useMemo(() => sources(loadFighters()), []);
  const mine = from.dwellings.filter((d) => d.nation === state.nation);
  const find = (id: string) => mine.find((d) => d.id === id);
  const set = (id: string, next: DwellingState) => setState((s) => ({ ...s, built: { ...s.built, [id]: next } }));
  const raise = (id: string) => {
    const [d, built] = [find(id), state.built[id]];
    if (!d) return;
    set(
      id,
      built
        ? raiseDwelling(d, built, now)
        : { level: 1, since: Object.fromEntries(d.fighters.map((f) => [f.troop, now])) },
    );
  };
  const take = (id: string) => {
    const [d, built] = [find(id), state.built[id]];
    if (!d || !built) return;
    const { state: next, taken } = takeFromDwelling(d, built, now);
    setState((s) => ({ ...s, own: addToArmy(s.own, taken), built: { ...s.built, [id]: next } }));
  };

  return (
    <BarracksView
      known={known}
      from={from}
      nation={state.nation}
      canChange
      army={state.own}
      dwellings={mine.map((d) => {
        const built = state.built[d.id];
        const level = built?.level ?? 0;
        return {
          id: d.id,
          level,
          open: true,
          cost: level < d.cost.length ? {} : null,
          stock: dwellingStock(d, built ?? { level: 1, since: {} }, now),
        };
      })}
      bands={sampleBands[state.nation]}
      fallen={sampleFallen}
      tool={
        <button type="button" onClick={() => setState((s) => ({ ...s, ahead: s.ahead + 6 * hour }))}>
          Проба: +6 годин
        </button>
      }
      onNation={(nation) => setState((s) => ({ ...s, nation }))}
      onRaise={raise}
      onTake={take}
    />
  );
}

export function Fighter(p: { id: string; known: Roster; foot: string; onOpen: (id: string) => void }) {
  const troop = p.known.troops[p.id];
  const url = p.known.portraits[p.id];
  if (!troop) return null;
  return (
    <button type="button" className="fb-card" title={troop.name} onClick={() => p.onOpen(p.id)}>
      {url && <img src={url} alt="" loading="lazy" />}
      <span className="fb-card-class">
        <Icon name={troop.class} size={14} />
      </span>
      <span className="fb-card-foot">
        <small>{troop.name}</small>
        <b>{p.foot}</b>
      </span>
    </button>
  );
}
