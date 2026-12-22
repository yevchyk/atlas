import {
  type DwellingState,
  dwellingStock,
  type NationId,
  raiseDwelling,
  type TroopDwelling,
  takeFromDwelling,
  terrainIds,
} from "@atlas/shared";
import { useEffect, useMemo, useState } from "react";
import { loadFighters, type Roster, sources } from "./data";
import { Icon } from "./icons";
import { nations, terrains } from "./words";

const storageKey = "atlas.barracks";
const hour = 3_600_000;

interface Saved {
  nation: Exclude<NationId, "wild">;
  built: Record<string, DwellingState>;
  /** Fighters who live in the barracks, by troop. */
  own: Record<string, number>;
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

/**
 * How a player gets fighters: buildings of the own nation send them little by little, others are met on the map.
 * A try-out on this phone: the real buildings will live on the server with the castle.
 */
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

  const { dwellings, wilds } = useMemo(() => sources(loadFighters()), []);
  const mine = dwellings.filter((d) => d.nation === state.nation);
  const army = Object.entries(state.own).filter(([id, n]) => n > 0 && known.troops[id]);

  const set = (id: string, next: DwellingState) => setState((s) => ({ ...s, built: { ...s.built, [id]: next } }));
  const take = (d: TroopDwelling) => {
    const built = state.built[d.id];
    if (!built) return;
    const { state: next, taken } = takeFromDwelling(d, built, now);
    setState((s) => {
      const own = { ...s.own };
      for (const [troop, n] of Object.entries(taken)) own[troop] = (own[troop] ?? 0) + n;
      return { ...s, own, built: { ...s.built, [d.id]: next } };
    });
  };

  return (
    <div className="fb-barracks">
      <div className="fb-segment" role="radiogroup" aria-label="Твоя фракція">
        {(["volnytsia", "kniazivstvo", "zona"] as const).map((n) => (
          // biome-ignore lint/a11y/useSemanticElements: a segmented switch, not a dot with a label
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={n === state.nation}
            className={n === state.nation ? "on" : ""}
            onClick={() => setState((s) => ({ ...s, nation: n }))}
          >
            {nations[n]}
          </button>
        ))}
      </div>

      {army.length > 0 && (
        <section>
          <h2>У казармі</h2>
          <div className="fb-cards">
            {army.map(([id, n]) => (
              <Fighter key={id} id={id} known={known} foot={`${n} / ${known.troops[id]?.count}`} />
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="fb-army-head">
          <h2>Будівлі фракції</h2>
          <span />
          <button type="button" onClick={() => setState((s) => ({ ...s, ahead: s.ahead + 6 * hour }))}>
            Проба: +6 годин
          </button>
        </div>
        <div className="fb-dwellings">
          {mine.map((d) => {
            const built = state.built[d.id];
            const levels = d.fighters[0]?.perDay.length ?? 1;
            const stock = dwellingStock(d, built ?? { level: 1, since: {} }, now);
            const ready = built ? stock.reduce((sum, s) => sum + s.ready, 0) : 0;
            return (
              <article key={d.id} className={built ? "built" : ""}>
                <header>
                  <h3>{d.name}</h3>
                  <span className="fb-levels" role="img" aria-label={`Рівень ${built?.level ?? 0} з ${levels}`}>
                    {Array.from({ length: levels }, (_, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: dots of a level never change places
                      <i key={i} className={i < (built?.level ?? 0) ? "full" : ""} />
                    ))}
                  </span>
                </header>
                <p>{d.about}</p>
                {stock.map((s) => {
                  const url = known.portraits[s.troop];
                  const later = d.fighters.find((f) => f.troop === s.troop)?.perDay.findIndex((n) => n > 0) ?? 0;
                  return (
                    <div key={s.troop} className="fb-coming">
                      {url && <img src={url} alt="" loading="lazy" />}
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
                <footer>
                  {!built && (
                    <button
                      type="button"
                      className="fb-main"
                      onClick={() =>
                        set(d.id, { level: 1, since: Object.fromEntries(d.fighters.map((f) => [f.troop, now])) })
                      }
                    >
                      {d.needsCard ? "Відкрити карткою" : "Збудувати"}
                    </button>
                  )}
                  {built && (
                    <button type="button" className="fb-main" disabled={ready === 0} onClick={() => take(d)}>
                      {ready === 0 ? "Ще нікого" : `Забрати ${ready}`}
                    </button>
                  )}
                  {built && built.level < levels && (
                    <button type="button" className="fb-quiet" onClick={() => set(d.id, raiseDwelling(d, built, now))}>
                      До {built.level + 1} рівня
                    </button>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      </section>

      <section>
        <h2>Зустрінеш на мапі</h2>
        <div className="fb-wilds">
          {terrainIds.map((t) => (
            <div key={t}>
              <h3>{terrains[t].replace(/^./, (c) => c.toUpperCase())}</h3>
              <div className="fb-cards">
                {(wilds.byTerrain[t] ?? []).map((w) => (
                  <Fighter
                    key={w.troop}
                    id={w.troop}
                    known={known}
                    foot={w.joins[0] === w.joins[1] ? `+${w.joins[0]}` : `${w.joins[0]}–${w.joins[1]}`}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Fighter({ id, known, foot }: { id: string; known: Roster; foot: string }) {
  const troop = known.troops[id];
  const url = known.portraits[id];
  if (!troop) return null;
  return (
    <div className="fb-card" title={troop.name}>
      {url && <img src={url} alt="" loading="lazy" />}
      <span className="fb-card-class">
        <Icon name={troop.class} size={14} />
      </span>
      <span className="fb-card-foot">
        <small>{troop.name}</small>
        <b>{foot}</b>
      </span>
    </div>
  );
}
