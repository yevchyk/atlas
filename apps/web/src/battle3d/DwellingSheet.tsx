import type { Balances, DwellingView, TroopDwelling } from "@atlas/shared";
import { Levels } from "../ui/HouseTile";
import { Lack, lacking, Price } from "../ui/Resource";
import { Sheet } from "../ui/Sheet";
import type { Roster } from "./data";
import { buildingOf } from "./portraits";

function wait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h} год ${minutes % 60} хв` : `${minutes} хв`;
}

/** Fighters of a building who can be taken right now. */
export const readyIn = (d: DwellingView): number => (d.level > 0 ? d.stock.reduce((sum, s) => sum + s.ready, 0) : 0);

/**
 * One building of the nation in full: who comes to it and when, what its next level costs.
 * Pure view: the barracks page and the town open the same one.
 */
export function DwellingSheet(p: {
  about: TroopDwelling;
  state: DwellingView;
  known: Roster;
  busy?: boolean | undefined;
  /** What the player has. */
  purse?: Balances | null | undefined;
  onRaise: (id: string, level: number) => void;
  onTake: (id: string) => void;
  /** A touch on a fighter's face. */
  onFighter?: ((troop: string) => void) | undefined;
  onClose: () => void;
}) {
  const { about, state, known } = p;
  const built = state.level > 0;
  const ready = readyIn(state);
  const picture = buildingOf(about.id);
  const short = state.open && state.cost ? lacking(p.purse, state.cost) : [];
  return (
    <Sheet
      title={about.name}
      art={picture && <img src={picture} alt="" className={built ? "" : "unbuilt"} />}
      aside={<Levels level={state.level} most={about.cost.length} />}
      actions={
        <>
          {!built && (
            <button
              type="button"
              className="fb-main wide"
              disabled={p.busy || !state.open || short.length > 0}
              onClick={() => p.onRaise(state.id, 1)}
            >
              {state.open ? "Збудувати" : "Потрібне креслення"}
            </button>
          )}
          {built && state.cost && (
            <button
              type="button"
              className="fb-quiet"
              disabled={p.busy || short.length > 0}
              onClick={() => p.onRaise(state.id, state.level + 1)}
            >
              До {state.level + 1} рівня
            </button>
          )}
          {built && (
            <button
              type="button"
              className="fb-main wide"
              disabled={p.busy || ready === 0}
              onClick={() => p.onTake(state.id)}
            >
              {ready === 0 ? "Ще нікого" : `Забрати ${ready}`}
            </button>
          )}
        </>
      }
      onClose={p.onClose}
    >
      <p>{about.about}</p>
      {state.stock.map((s) => {
        const url = known.portraits[s.troop];
        const later = about.fighters.find((f) => f.troop === s.troop)?.perDay.findIndex((n) => n > 0) ?? 0;
        return (
          <div key={s.troop} className="fb-coming">
            <button type="button" aria-label={known.troops[s.troop]?.name} onClick={() => p.onFighter?.(s.troop)}>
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
      {!state.open && <p className="fb-hint">Потрібне креслення. Його можна здобути в битві.</p>}
      {state.open && state.cost && (
        <div className="ui-bill">
          <Price of={state.cost} purse={p.purse} />
        </div>
      )}
      <Lack of={short} />
    </Sheet>
  );
}
