import type { Balances } from "@atlas/shared";
import type { Roster } from "../battle3d/data";
import { Levels } from "../ui/Levels";
import { Price } from "../ui/Resource";
import { big, duration, many } from "../ui/words";
import { type Doings, order, take } from "./doings";
import { Facade } from "./Facade";
import { workLine, workNames } from "./HousePanel";
import { menAt, type YardHouse, yields } from "./yard";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./ledger.css";

/** The panel comes over the lower lines: the chosen one moves up into sight. */
const sight = (row: HTMLElement | null) => row?.scrollIntoView({ block: "nearest", behavior: "smooth" });

/** Houses line by line. Everything is done right in the line; a touch on a house chooses it. */
export function HouseRows(p: {
  houses: readonly YardHouse[];
  chosen: string | null;
  known: Roster;
  /** Game time, milliseconds. */
  now: number;
  purse: Balances | null;
  busy?: boolean | undefined;
  doings: Pick<Doings, "onBuild" | "onRepair" | "onRaise" | "onTake" | "onCollect" | "onPlace">;
  onChoose: (id: string | null) => void;
}) {
  const { chosen, known, now, purse } = p;
  return (
    <ul className="yl-rows">
      {p.houses.map((h) => {
        return (
          <li
            key={h.id}
            className={`${h.level > 0 && !h.archived ? "" : "unbuilt"} ${h.id === chosen ? "chosen" : ""}`}
            ref={h.id === chosen ? sight : undefined}
          >
            <button
              type="button"
              className="yl-about"
              aria-expanded={h.id === chosen}
              onClick={() => p.onChoose(h.id === chosen ? null : h.id)}
            >
              <span className="yl-art">
                <Facade house={h.id} face={h.face} known={known} />
              </span>
              <span className="yl-words">
                <b>{h.name}</b>
                {h.level === 0 && h.work?.gives ? (
                  <small>{big(h.work.gives)}</small>
                ) : (
                  <Levels level={h.level} most={h.most} />
                )}
                <Line house={h} now={now} purse={purse} />
              </span>
            </button>
            <Key {...p} house={h} />
          </li>
        );
      })}
    </ul>
  );
}

/** What can be done with a house this very moment; nothing when nothing can. */
function Key({
  house: h,
  known,
  busy,
  doings,
}: Pick<Parameters<typeof HouseRows>[0], "known" | "busy" | "doings"> & { house: YardHouse }) {
  if (yields(h)) {
    return (
      <button
        type="button"
        className="fb-main"
        disabled={busy}
        onClick={(e) => take(h, e.currentTarget, known, doings)}
      >
        Забрати
      </button>
    );
  }
  if (h.archived && h.room) {
    return (
      <button type="button" className="fb-quiet" disabled={busy} onClick={() => doings.onPlace(h.id, true)}>
        Поставити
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
      onClick={() => order(h, work, doings)}
    >
      {workNames[work.what]}
    </button>
  );
}

/** One line under the name: what lies there, what it costs, why not now. */
function Line({ house: h, now, purse }: { house: YardHouse; now: number; purse: Balances | null }) {
  const men = menAt(h);
  if (h.archived) return <small>В архіві, нові не приходять</small>;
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
  // Three of them offer it, and only the first one gets it.
  if (h.work?.gift) return <small className="yl-gift">Перша задарма</small>;
  if (h.work) return <Price of={h.work.cost} purse={purse} />;
  return <small>{h.now && big(h.now)}</small>;
}
