import type { ArmyView, Balances, CastleBuildingsView } from "@atlas/shared";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../battle3d/icons";
import { nations } from "../battle3d/words";
import { type Hour, hours } from "../town3d/hour";
import { ChosenHouse } from "./ChosenHouse";
import type { Doings } from "./doings";
import { type Move, movesAfter } from "./HousePanel";
import { HouseRows } from "./HouseRows";
import { useKnown } from "./known";
import { useNow } from "./now";
import { byUrgency, yardOf } from "./yard";
import "./household.css";
import "./ledger.css";

const day = (iso: string) =>
  new Date(iso).toLocaleString("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

const hourNames: Record<Hour, string> = { morning: "Ранок", day: "День", evening: "Вечір", night: "Ніч" };

export interface LedgerProps extends Doings {
  move?: Move | undefined;
  army: Pick<ArmyView, "nation" | "dwellings" | "estate">;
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
    () => byUrgency(yardOf({ view, dwellings: army.dwellings, estate: army.estate, from, known, purse: balances })),
    [view, army.dwellings, army.estate, from, known, balances],
  );
  const house = yard.find((h) => h.id === chosen);
  const root = useRef<HTMLDivElement>(null);
  const later = p.move ? movesAfter(p.move, now) : null;
  const still = (iso: string | null) => iso && Date.parse(iso) > now && day(iso);
  const [weak, safe] = [still(view.siege.debuffUntil), still(view.siege.shieldUntil)];

  return (
    <div ref={root} className={`yl ${house ? "asked" : ""}`}>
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
      <HouseRows
        houses={yard}
        chosen={chosen}
        known={known}
        now={now}
        purse={balances}
        busy={busy}
        doings={p}
        onChoose={setChosen}
      />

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
        {p.move && !later && (
          <button type="button" className="fb-quiet" onClick={p.move.go}>
            <Icon name="walk" size={24} />
            Перенести замок
          </button>
        )}
        <p className="fb-hint">
          {[army.nation && nations[army.nation], later && `Перенести замок можна після ${later}`]
            .filter(Boolean)
            .join(". ")}
        </p>
      </section>

      {/* The rows fade out where the panel begins; the panel itself must not fade with them. */}
      {house &&
        createPortal(
          <div className="yl-over">
            <ChosenHouse
              key={house.id}
              house={house}
              view={view}
              dwellings={army.dwellings}
              estate={army.estate}
              from={from}
              known={known}
              balances={balances}
              busy={busy}
              now={now}
              doings={p}
              onChoose={setChosen}
            />
          </div>,
          root.current?.closest(".fb-hall") ?? document.body,
        )}
    </div>
  );
}
