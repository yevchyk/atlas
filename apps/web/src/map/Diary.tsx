import { type FindsView, type FoundCounts, onShelf } from "@atlas/shared";
import { useEffect, useState } from "react";
import { api } from "../api";
import { dayOf, getWalked, type Walked } from "../location/walked";
import { Price } from "../ui/Resource";
import { Sheet } from "../ui/Sheet";
import { troubleText } from "../ui/trouble";
import { far } from "../ui/words";
import { FindSign } from "./FindSign";
import { findRules } from "./finds";
import "./diary.css";

const DAY = 86_400_000;

/** The walker's diary: how far they have gone and what they have found. */
export function Diary({ onClose }: { onClose: () => void }) {
  const [found, setFound] = useState<FoundCounts | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    api<FindsView>("/finds").then(
      (view) => setFound(view.found),
      (error: unknown) => setSaid(troubleText(error)),
    );
  }, []);
  return (
    <Sheet title="Щоденник мандрівника" onClose={onClose}>
      <DiaryPages walked={getWalked()} found={found} />
      {said && <p role="alert">{said}</p>}
    </Sheet>
  );
}

/** The pages themselves. `found` is null while unknown. */
export function DiaryPages({
  walked,
  found,
  now = Date.now(),
}: {
  walked: Walked;
  found: FoundCounts | null;
  now?: number;
}) {
  const week = Array.from({ length: 7 }, (_, i) => {
    const at = now - (6 - i) * DAY;
    return {
      day: dayOf(at),
      name: new Date(at).toLocaleDateString("uk-UA", { weekday: "short" }),
      metres: walked.days[dayOf(at)] ?? 0,
    };
  });
  const most = Math.max(1000, ...week.map((d) => d.metres));
  const today = week[6]?.metres ?? 0;
  return (
    <div className="dy">
      <section className="dy-walk" aria-label="Пройдено">
        <p>
          <b>{today > 0 ? far(today) : "0 м"}</b>
          <small>сьогодні</small>
        </p>
        <p>
          <b>{walked.total > 0 ? far(walked.total) : "0 м"}</b>
          <small>усього з грою</small>
        </p>
        <ul aria-label="Останній тиждень">
          {week.map((d) => (
            <li key={d.day} title={far(d.metres)}>
              <i style={{ height: `${Math.round((d.metres / most) * 100)}%` }} />
              <small>{d.name}</small>
            </li>
          ))}
        </ul>
        <small>Дорогу рахує тільки твій телефон. Сервер її не знає.</small>
      </section>
      {found &&
        findRules.shelves.map((shelf) => {
          const have = onShelf(shelf, found);
          const full = have === shelf.finds.length;
          return (
            <section key={shelf.id} className={full ? "dy-shelf full" : "dy-shelf"}>
              <h3>
                {shelf.name}{" "}
                <small>
                  {have} з {shelf.finds.length}
                </small>
              </h3>
              <ul>
                {shelf.finds.map((find) => {
                  const count = found[find.id] ?? 0;
                  return (
                    <li key={find.id} className={find.weight === 1 ? "rare" : undefined}>
                      <FindSign id={find.id} hidden={count === 0} />
                      <span>{count > 0 ? find.name : "?"}</span>
                    </li>
                  );
                })}
              </ul>
              <p>
                {full ? "Повна полиця принесла" : "За повну полицю"} <Price of={shelf.prize} />
              </p>
            </section>
          );
        })}
      {found && <p className="fb-hint">Старі речі трапляються у скринях на мапі. Рідкісні мають золотий обідок.</p>}
    </div>
  );
}
