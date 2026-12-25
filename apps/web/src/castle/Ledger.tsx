import type { ArmyView, Balances, CastleBuildingsView, CastleView } from "@atlas/shared";
import { useMemo, useState } from "react";
import { Icon } from "../battle3d/icons";
import { buildingOf } from "../battle3d/portraits";
import { nations } from "../battle3d/words";
import { type Hour, hours } from "../town3d/hour";
import { Levels } from "../ui/HouseTile";
import { Price } from "../ui/Resource";
import { duration, many } from "../ui/words";
import { ChosenHouse } from "./ChosenHouse";
import { type Doings, order, take } from "./doings";
import { workLine, workNames } from "./HousePanel";
import { useKnown } from "./known";
import { useNow } from "./now";
import { urgency, type YardHouse, yardOf, yields } from "./yard";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./household.css";
import "./ledger.css";

const day = (iso: string) =>
  new Date(iso).toLocaleString("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** The panel comes over the lower lines: the chosen one moves up into sight. */
const sight = (row: HTMLElement | null) => row?.scrollIntoView({ block: "nearest", behavior: "smooth" });

const hourNames: Record<Hour, string> = { morning: "Ранок", day: "День", evening: "Вечір", night: "Ніч" };

export interface LedgerProps extends Doings {
  castle: CastleView;
  army: Pick<ArmyView, "nation" | "dwellings">;
  view: CastleBuildingsView;
  /** Client time when `view` came from the server. */
  receivedAt: number;
  balances: Balances | null;
  busy?: boolean;
  message?: string | null;
  hour: Hour | null;
  onHour: (hour: Hour | null) => void;
  onFlight: () => void;
}

/**
 * The same houses as a ledger: on top what only waits to be taken, then what can be built now, then the rest.
 * Everything is done right in the line; a touch on a house opens it in full.
 */
export function Ledger(p: LedgerProps) {
  const { view, army, balances, busy } = p;
  const { known, from } = useKnown();
  const now = Date.parse(view.now) + (useNow() - p.receivedAt);
  const [chosen, setChosen] = useState<string | null>(null);
  const yard = useMemo(
    () =>
      yardOf({ view, dwellings: army.dwellings, from, known, purse: balances })
        .map((h, i) => ({ h, i }))
        .sort((a, b) => urgency(a.h) - urgency(b.h) || a.i - b.i)
        .map(({ h }) => h),
    [view, army.dwellings, from, known, balances],
  );
  const house = yard.find((h) => h.id === chosen);
  const still = (iso: string | null) => iso && Date.parse(iso) > now && day(iso);
  const [weak, safe] = [still(view.siege.debuffUntil), still(view.siege.shieldUntil)];

  const act = (h: YardHouse) => {
    if (yields(h)) {
      return (
        <button type="button" className="fb-main" disabled={busy} onClick={(e) => take(h, e.currentTarget, known, p)}>
          Забрати
        </button>
      );
    }
    const { work } = h;
    if (!work || work.stop) return null;
    return (
      <button
        type="button"
        className={work.what === "raise" ? "fb-quiet" : "fb-main"}
        disabled={busy}
        onClick={() => order(h, work, p)}
      >
        {workNames[work.what]}
      </button>
    );
  };

  return (
    <div className={`yl ${house ? "asked" : ""}`}>
      {p.message && (
        <p className="hs-said" role="status">
          {p.message}
        </p>
      )}
      {(weak || safe) && (
        <div className="yl-siege">
          {weak && (
            <p className="hs-bad">
              <Icon name="condition" size={18} />
              Після облоги дохід і найм слабші до {weak}
            </p>
          )}
          {safe && (
            <p>
              <Icon name="hold" size={18} />
              На замок не нападуть до {safe}
            </p>
          )}
        </div>
      )}
      <ul className="yl-rows">
        {yard.map((h) => {
          const picture = buildingOf(h.id);
          return (
            <li
              key={h.id}
              className={`${h.level > 0 ? "" : "unbuilt"} ${h.id === chosen ? "chosen" : ""}`}
              ref={h.id === chosen ? sight : undefined}
            >
              <button
                type="button"
                className="yl-about"
                aria-expanded={h.id === chosen}
                onClick={() => setChosen(h.id === chosen ? null : h.id)}
              >
                <span className="yl-art">
                  {picture ? <img src={picture} alt="" loading="lazy" /> : <Icon name="house" size={34} />}
                </span>
                <span className="yl-words">
                  <b>{h.name}</b>
                  <Levels level={h.level} most={h.most} />
                  <Line house={h} now={now} purse={balances} />
                </span>
              </button>
              {act(h)}
            </li>
          );
        })}
      </ul>

      <section className="yl-look">
        <h2>Пора дня над містом</h2>
        <nav className="fb-segment" aria-label="Пора дня">
          <button type="button" className={p.hour === null ? "on" : ""} onClick={() => p.onHour(null)}>
            Зараз
          </button>
          {hours.map((h) => (
            <button
              key={h}
              type="button"
              className={p.hour === h ? "on" : ""}
              aria-label={hourNames[h]}
              onClick={() => p.onHour(h)}
            >
              {hourNames[h]}
            </button>
          ))}
        </nav>
        <button type="button" className="fb-quiet" onClick={p.onFlight}>
          <Icon name="bird" size={24} />
          Облетіти місто
        </button>
        <p className="fb-hint">
          {army.nation && `${nations[army.nation]}. `}Перенести замок можна після{" "}
          {new Date(p.castle.relocateAfter).toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}.
        </p>
      </section>

      {house && (
        <ChosenHouse
          key={house.id}
          house={house}
          view={view}
          dwellings={army.dwellings}
          from={from}
          known={known}
          balances={balances}
          busy={busy}
          now={now}
          doings={p}
          onChoose={setChosen}
        />
      )}
    </div>
  );
}

/** One line under the name: what lies there, what it costs, why not now. */
function Line({ house: h, now, purse }: { house: YardHouse; now: number; purse: Balances | null }) {
  const men = h.men.reduce((sum, m) => sum + m.n, 0);
  if (h.calls) return <small>{h.gold.toLocaleString("uk-UA")} золота</small>;
  if (men > 0) return <small>{many(men, ["боєць чекає", "бійці чекають", "бійців чекають"])}</small>;
  if (h.works) {
    const { from, until, level } = h.works;
    return (
      <>
        <small>
          рівень {level}, ще {duration(until - now)}
        </small>
        <span className="fb-bar">
          <i style={{ width: `${Math.min(100, Math.max(0, (100 * (now - from)) / Math.max(1, until - from)))}%` }} />
        </span>
      </>
    );
  }
  // What it costs matters once it can be bought at all.
  if (h.work?.stop && h.work.stop.why !== "lack") return <small>{workLine(h.work, now)}</small>;
  if (h.work) return <Price of={h.work.cost} purse={purse} />;
  return <small>{h.now}</small>;
}
