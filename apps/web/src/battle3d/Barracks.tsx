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
  type TroopDwelling,
  type TroopSources,
  takeFromDwelling,
  terrainIds,
} from "@atlas/shared";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Price } from "../ui/Resource";
import { Bands } from "./Bands";
import { BigCard } from "./BigCard";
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

function wait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h} год ${minutes % 60} хв` : `${minutes} хв`;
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

/** How a player gets fighters: buildings of the own nation send them little by little, others are met on the map. */
export function BarracksView(p: BarracksProps) {
  const { known, from } = p;
  const army = Object.entries(p.army).filter(([id, n]) => n > 0 && known.troops[id]);
  const away = Object.entries(p.away ?? {}).filter(([id, n]) => n > 0 && known.troops[id]);
  /** The card on the whole screen and those it lies among. */
  const [open, setOpen] = useState<{ id: string; among: readonly string[] } | null>(null);
  const look = (among: readonly string[]) => (id: string) => setOpen({ id, among });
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
        <Bands bands={p.bands} fallen={p.fallen} known={known} busy={p.busy} onBreakUp={p.onBreakUp} />
      )}
      {army.length > 0 && (
        <section>
          <h2>У казармі</h2>
          <div className="fb-cards">
            {army.map(([id, n]) => (
              <Fighter key={id} id={id} known={known} foot={`${n}`} onOpen={look(army.map(([a]) => a))} />
            ))}
          </div>
        </section>
      )}
      {away.length > 0 && (
        <section>
          <h2>У битвах</h2>
          <div className="fb-cards">
            {away.map(([id, n]) => (
              <Fighter key={id} id={id} known={known} foot={`${n}`} onOpen={look(away.map(([a]) => a))} />
            ))}
          </div>
        </section>
      )}
      {p.nearby}

      {p.dwellings.length > 0 && (
        <section>
          <div className="fb-army-head">
            <h2>Будівлі фракції</h2>
            <span />
            {p.tool}
          </div>
          <div className="fb-dwellings">
            {p.dwellings.map((d) => {
              const about = from.dwellings.find((x) => x.id === d.id);
              return about ? (
                <Dwelling key={d.id} about={about} state={d} onOpen={look(about.fighters.map((f) => f.troop))} {...p} />
              ) : null;
            })}
          </div>
        </section>
      )}

      <section>
        <h2>Зустрінеш на мапі</h2>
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
      {open && (
        <BigCard {...open} known={known} onTurn={(id) => setOpen({ ...open, id })} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

function Dwelling(p: BarracksProps & { about: TroopDwelling; state: DwellingView; onOpen: (troop: string) => void }) {
  const { about, state, known } = p;
  const built = state.level > 0;
  const levels = about.cost.length;
  const ready = built ? state.stock.reduce((sum, s) => sum + s.ready, 0) : 0;
  const picture = buildingOf(about.id);
  return (
    <article className={built ? "built" : ""}>
      {picture && <img className="fb-building" src={picture} alt="" loading="lazy" />}
      <header>
        <h3>{about.name}</h3>
        <span className="fb-levels" role="img" aria-label={`Рівень ${state.level} з ${levels}`}>
          {about.cost.map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: dots of a level never change places
            <i key={i} className={i < state.level ? "full" : ""} />
          ))}
        </span>
      </header>
      <p>{about.about}</p>
      {state.stock.map((s) => {
        const url = known.portraits[s.troop];
        const later = about.fighters.find((f) => f.troop === s.troop)?.perDay.findIndex((n) => n > 0) ?? 0;
        return (
          <div key={s.troop} className="fb-coming">
            <button type="button" aria-label={known.troops[s.troop]?.name} onClick={() => p.onOpen(s.troop)}>
              {url && <img src={url} alt="" loading="lazy" />}
            </button>
            <div>
              <b>{known.troops[s.troop]?.name}</b>
              <small>
                {s.perDay === 0
                  ? `з ${later + 1} рівня`
                  : !built
                    ? `${s.perDay} на день`
                    : s.next === null
                      ? "повно, забирай"
                      : `${s.perDay} на день, наступний за ${wait(s.next)}`}
              </small>
              <span className="fb-bar">
                <i style={{ width: `${built && s.most > 0 ? (100 * s.ready) / s.most : 0}%` }} />
              </span>
            </div>
            <strong>{built ? s.ready : ""}</strong>
          </div>
        );
      })}
      {!state.open && <small className="fb-hint">Відкриває картка. Її можна здобути в битві.</small>}
      <footer>
        {!built && (
          <button
            type="button"
            className="fb-main"
            disabled={p.busy || !state.open}
            onClick={() => p.onRaise(state.id, 1)}
          >
            {state.open ? "Збудувати" : "Потрібна картка"}
          </button>
        )}
        {built && (
          <button type="button" className="fb-main" disabled={p.busy || ready === 0} onClick={() => p.onTake(state.id)}>
            {ready === 0 ? "Ще нікого" : `Забрати ${ready}`}
          </button>
        )}
        {built && state.cost && (
          <button
            type="button"
            className="fb-quiet"
            disabled={p.busy}
            onClick={() => p.onRaise(state.id, state.level + 1)}
          >
            До {state.level + 1} рівня
          </button>
        )}
        {state.open && state.cost && <Price of={state.cost} />}
      </footer>
    </article>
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
