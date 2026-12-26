import type { Balances, CastleBuildingsView, ResourceId } from "@atlas/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../battle3d/icons";
import { useBack, useEscape } from "../ui/back";
import { Levels } from "../ui/Levels";
import { Lack, Price, ResourceIcon } from "../ui/Resource";
import { big, duration, many } from "../ui/words";
import { menAt, type Work, type YardHouse, yields } from "./yard";
import "./panel.css";

export const workNames: Record<Work["what"], string> = {
  build: "Збудувати",
  raise: "Покращити",
  repair: "Полагодити",
};

const span = (minutes: number) => duration(minutes * 60_000);

/** The castle may go to another place: from what moment on, and the way to choose where. */
export interface Move {
  from: number;
  go: () => void;
}

/** After what day the castle may move again; nothing when it may now. */
export const movesAfter = (move: Move, now: number): string | null =>
  move.from > now ? new Date(move.from).toLocaleDateString("uk-UA", { day: "numeric", month: "long" }) : null;

/** Why a work waits, or what it brings when nothing is in its way. */
export function workLine(work: Work, now: number): string | null {
  const { stop } = work;
  if (stop?.why === "needs") return `Спершу ${stop.name}, рівень ${stop.level}`;
  if (stop?.why === "blueprint") return "Креслення здобувають у битвах";
  if (stop?.why === "place") return "Усі місця зайняті: прибери щось в архів або підніми ратушу";
  if (stop?.why === "busy") {
    return stop.until === null ? "Будівельники зайняті" : `Будівельники зайняті ще ${duration(stop.until - now)}`;
  }
  if (!work.gives) return null;
  return work.what === "raise" ? `Далі: ${work.gives}` : big([work.gives, work.beside].filter(Boolean).join(", "));
}

/** What the treasury says of itself under the number. */
function goldLine(income: CastleBuildingsView["income"], weak: boolean, now: number): string {
  const day = `${(income.perDay.gold ?? 0).toLocaleString("uk-UA")} на добу`;
  const left = income.fullAt ? Date.parse(income.fullAt) - now : 0;
  const when = left > 0 ? `повна через ${duration(left)}` : "повна, більше не влазить";
  return weak ? `після облоги лише ${day}` : `${day}, ${when}`;
}

/**
 * The chosen house in two lines over the menu: what it gives now with a key to take it, and what its next level
 * costs with a key to order it. The town stays in sight and in hand; a touch on the name tells the rest.
 */
export function HousePanel(p: {
  house: YardHouse;
  /** What the treasury brings; houses of the nation have none. */
  income?: CastleBuildingsView["income"] | undefined;
  /** After a lost siege the treasury fills slowly. */
  weak: boolean;
  /** Game time, milliseconds. */
  now: number;
  purse: Balances | null;
  busy?: boolean | undefined;
  /** Those who come to a house of the nation: a face, how many wait, when the next one comes. */
  comers?: ReactNode;
  onOrder: (house: YardHouse, work: Work) => void;
  onCancel: (house: YardHouse) => void;
  /** Takes the gold or the fighters; `from` is the key. */
  onTake: (house: YardHouse, from: Element) => void;
  /** To a place in the castle, or to the archive. */
  onPlace?: ((house: YardHouse, stands: boolean) => void) | undefined;
  /** Goes in: to the counter of the market, to the heroes who wait. */
  onEnter?: ((house: YardHouse) => void) | undefined;
  /** What the castle is called; the hall is where it gets another name. */
  title?: string | undefined;
  onNaming?: (() => void) | undefined;
  move?: Move | undefined;
  onChoose: (id: string) => void;
  onClose: () => void;
}) {
  const { house, now } = p;
  const { work, works } = house;
  const [more, setMore] = useState(false);
  const root = useRef<HTMLElement>(null);
  useBack(p.onClose);
  useEscape(p.onClose);
  useEffect(() => root.current?.focus({ preventScroll: true }), []);
  const lack: readonly ResourceId[] = work?.stop?.why === "lack" ? work.stop.of : [];
  const men = menAt(house);
  const hall = house.id === "town-hall" && house.level > 0;
  const later = p.move ? movesAfter(p.move, now) : null;

  return (
    <section ref={root} className="hp" tabIndex={-1} aria-label={house.name}>
      <header>
        <button type="button" className="hp-name" aria-expanded={more} onClick={() => setMore(!more)}>
          <h2>{house.name}</h2>
          <Levels level={house.level} most={house.most} />
          <span className="hp-more" aria-hidden="true" />
        </button>
        <button type="button" className="hp-close" aria-label="Закрити" onClick={p.onClose}>
          <Icon name="close" size={17} />
        </button>
      </header>
      {more && (
        <p className="hp-about">
          {house.about}
          {work?.helped && work.minutes !== null && ` Перші будинки зводять із сусідами, тож за ${span(work.minutes)}.`}
        </p>
      )}

      {house.hurt ? (
        <div className="hp-row">
          <p className="hp-bad">Пошкоджена в облозі, не працює</p>
        </div>
      ) : hall ? (
        <div className="hp-row">
          <ResourceIcon id="gold" />
          <p>
            <b>
              {house.gold.toLocaleString("uk-UA")}
              {p.income?.caps.gold ? ` з ${p.income.caps.gold.toLocaleString("uk-UA")}` : ""} золота
            </b>
            {p.income && <small>{goldLine(p.income, p.weak, now)}</small>}
          </p>
          <button
            type="button"
            className="fb-main"
            disabled={p.busy || house.gold < 1}
            onClick={(e) => p.onTake(house, e.currentTarget)}
          >
            Забрати
          </button>
        </div>
      ) : house.archived ? (
        <>
          <div className="hp-row whole">{p.comers}</div>
          <div className="hp-row">
            <Icon name="house" size={24} />
            <p>
              <b>В архіві</b>
              <small>Рівень і бійці збережені, нові не приходять</small>
            </p>
            <button type="button" className="fb-main" disabled={p.busy} onClick={() => p.onPlace?.(house, true)}>
              {house.room ? "Поставити" : "Замість…"}
            </button>
          </div>
        </>
      ) : house.fighters && house.level > 0 ? (
        <div className="hp-row">
          {p.comers}
          <button
            type="button"
            className="fb-main"
            disabled={p.busy || men === 0}
            onClick={(e) => p.onTake(house, e.currentTarget)}
          >
            {men === 0 ? "Ще нікого" : "Забрати"}
          </button>
        </div>
      ) : house.fighters ? (
        <div className="hp-row whole">{p.comers}</div>
      ) : (
        house.now && (
          <div className="hp-row">
            <p>
              <b>
                {p.onEnter && house.heroes > 0
                  ? many(house.heroes, ["герой чекає", "герої чекають", "героїв чекають"])
                  : big(house.now)}
              </b>
            </p>
            {p.onEnter && (
              <button type="button" className="fb-main" onClick={() => p.onEnter?.(house)}>
                {house.id === "market" ? "Торгувати" : "Найняти"}
              </button>
            )}
          </div>
        )
      )}

      {works ? (
        <div className="hp-row">
          <Icon name="time" size={24} />
          <p>
            <b>
              Рівень {works.level}: {duration(works.until - now)}
            </b>
            <span className="fb-bar">
              <i
                style={{
                  width: `${Math.min(100, Math.max(0, (100 * (now - works.from)) / Math.max(1, works.until - works.from)))}%`,
                }}
              />
            </span>
          </p>
          <button type="button" className="fb-quiet" disabled={p.busy} onClick={() => p.onCancel(house)}>
            Скасувати
          </button>
        </div>
      ) : work ? (
        <div className="hp-row">
          <p>
            {work.gift ? <b>Задарма: зводить громада</b> : <Price of={work.cost} purse={p.purse} />}
            <small>{work.gift ? "Але тільки одну, далі за золото" : workLine(work, now)}</small>
          </p>
          {lack.length > 0 ? (
            <button type="button" className="fb-quiet" onClick={() => setMore(true)}>
              Де взяти?
            </button>
          ) : work.stop?.why === "needs" ? (
            <button
              type="button"
              className="fb-quiet"
              onClick={() => work.stop?.why === "needs" && p.onChoose(work.stop.building)}
            >
              Туди
            </button>
          ) : (
            <button
              type="button"
              className={yields(house) ? "fb-quiet" : "fb-main"}
              disabled={p.busy || work.stop !== null}
              onClick={() => p.onOrder(house, work)}
            >
              {workNames[work.what]}
              {work.minutes !== null && !work.stop && (
                <span className="hp-time">
                  <Icon name="time" size={13} />
                  {span(work.minutes)}
                </span>
              )}
            </button>
          )}
        </div>
      ) : (
        !house.archived && <p className="hp-done">Вищого рівня немає</p>
      )}
      {more && p.onPlace && house.fighters && house.level > 0 && !house.archived && (
        <div className="hp-row">
          <Icon name="house" size={24} />
          <p>
            <b>Звільнити місце</b>
            <small>В архіві рівень і бійці збережуться</small>
          </p>
          <button type="button" className="fb-quiet" disabled={p.busy} onClick={() => p.onPlace?.(house, false)}>
            В архів
          </button>
        </div>
      )}
      {hall && p.title && p.onNaming && (
        <div className="hp-row">
          <Icon name="flag" size={24} />
          <p>
            <b>{p.title}</b>
          </p>
          <button type="button" className="fb-quiet" onClick={p.onNaming}>
            Назвати
          </button>
        </div>
      )}
      {hall && more && p.move && (
        <div className="hp-row">
          <Icon name="walk" size={24} />
          <p>
            <b>Переїзд</b>
            <small>{later ? `можна після ${later}` : "замок стане там, де обереш"}</small>
          </p>
          <button type="button" className="fb-quiet" disabled={p.busy || later !== null} onClick={p.move.go}>
            Перенести
          </button>
        </div>
      )}
      {more && <Lack of={lack} />}
    </section>
  );
}
