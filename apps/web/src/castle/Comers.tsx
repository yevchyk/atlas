import type { DwellingView, TroopDwelling } from "@atlas/shared";
import type { Roster } from "../battle3d/data";
import "./panel.css";

/** Nobody counts the minutes of hours. */
const roughly = (ms: number) => {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return minutes < 60 ? `${minutes} хв` : `${Math.round(minutes / 60)} год`;
};

/** Who comes to a house of the nation: a face, how many wait at the door, when the next one is here. Before it is built, their names. */
export function Comers(p: {
  about: TroopDwelling;
  state: DwellingView;
  known: Roster;
  onFighter: (troop: string) => void;
}) {
  return (
    <div className={`hp-comers ${p.state.level === 0 ? "named" : ""}`}>
      {p.state.stock.map((s) => {
        const from = (p.about.fighters.find((f) => f.troop === s.troop)?.perWeek.findIndex((n) => n > 0) ?? 0) + 1;
        const name = p.known.troops[s.troop]?.name ?? s.troop;
        const later = s.perWeek === 0;
        return (
          <button
            key={s.troop}
            type="button"
            className={later ? "later" : ""}
            aria-label={name}
            title={name}
            onClick={() => p.onFighter(s.troop)}
          >
            <img src={p.known.portraits[s.troop] ?? ""} alt="" />
            {p.state.level === 0 ? <b>{name}</b> : !later && <b>{s.ready}</b>}
            <small>
              {later
                ? `з ${from} рівня`
                : p.state.level === 0
                  ? `${s.perWeek} на тиждень`
                  : s.next === null
                    ? "повно"
                    : `+1 за ${roughly(s.next)}`}
            </small>
          </button>
        );
      })}
    </div>
  );
}
