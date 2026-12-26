import type { NightPlan } from "@atlas/battle/field";
import { type FindsView, type FoundCounts, onShelf, type PlayerNation, type PlayerProgress } from "@atlas/shared";
import { type ReactNode, useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../battle3d/icons";
import { cutOf, portraitOf } from "../battle3d/portraits";
import { nations } from "../battle3d/words";
import { dayOf, getWalked, type Walked } from "../location/walked";
import { Price } from "../ui/Resource";
import { Sheet } from "../ui/Sheet";
import { troubleText } from "../ui/trouble";
import { far } from "../ui/words";
import { FindSign } from "./FindSign";
import type { Face } from "./face";
import { findRules } from "./finds";
import { GuardSign } from "./GuardSign";
import type { Held } from "./guards";
import { Later } from "./Later";
import { type Landmark, type Stamp, titleOf } from "./landmarks";
import { way } from "./reach";
import { SealSign } from "./SealSign";
import "./diary.css";

const DAY = 86_400_000;

const share = ({ xp, from, next }: PlayerProgress) => (next === null ? 100 : ((xp - from) / (next - from)) * 100);

/** The walker's diary: who they are, how far they have gone and what they have found. */
export function Diary(p: {
  name: string;
  face: Face;
  /** Null while the server has not told yet. */
  progress: PlayerProgress | null;
  city: City;
  night: NightPlan | null;
  /** The first steps, while there are any. */
  steps: ReactNode;
  onSettings: () => void;
  onClose: () => void;
}) {
  const { city, face, progress } = p;
  const [found, setFound] = useState<FoundCounts | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [faces, setFaces] = useState(false);
  useEffect(() => {
    api<FindsView>("/finds").then(
      (view) => setFound(view.found),
      (error: unknown) => setSaid(troubleText(error)),
    );
  }, []);
  return (
    <Sheet
      title={p.name}
      face
      art={
        face.url && (
          <>
            <img src={face.url} alt="" style={{ objectPosition: cutOf(face.id) }} />
            {face.among.length > 1 && (
              <button type="button" className="dy-change" aria-expanded={faces} onClick={() => setFaces(!faces)}>
                {faces ? "Лишити це" : "Інше обличчя"}
              </button>
            )}
          </>
        )
      }
      aside={
        <button type="button" className="fb-round" aria-label="Налаштування" onClick={p.onSettings}>
          <Icon name="menu" />
        </button>
      }
      onClose={p.onClose}
    >
      {progress && (
        <p className="gh-level">
          <b>Рівень {progress.level}</b>
          <small>{progress.next === null ? "найвищий" : `${progress.xp} з ${progress.next} досвіду`}</small>
          <span className="fb-bar">
            <i style={{ width: `${share(progress)}%` }} />
          </span>
        </p>
      )}
      {faces && <Faces face={face} />}
      {p.steps}
      <CityPage city={city} side={face.nation} />
      <Later stamps={city.stamps.length} night={p.night} />
      <DiaryPages walked={getWalked()} found={found} />
      <a className="ui-row dy-beasts" href="#/battles/army/beasts">
        <Icon name="monster" />
        Бестіарій
      </a>
      {said && <p role="alert">{said}</p>}
    </Sheet>
  );
}

/** Whose face the player wears on the map. */
function Faces({ face }: { face: Face }) {
  return (
    <>
      <div className="gh-faces" role="radiogroup" aria-label="Обличчя">
        {face.among.map((id) => (
          // biome-ignore lint/a11y/useSemanticElements: a face is chosen by its picture, not by a dot
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === face.id}
            className={id === face.id ? "on" : undefined}
            onClick={() => face.wear(id)}
          >
            <img src={portraitOf(id) ?? ""} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <p className="fb-hint">Здолаєш нового звіра, і його подоба теж стане твоєю.</p>
    </>
  );
}

export interface City {
  stamps: readonly Stamp[];
  next: { place: Landmark; metres: number } | null;
  /** Shows the way to it on the map. */
  onGo: (place: Landmark) => void;
  /** Turns the page to a stamp that is already there. */
  onSeal: (stamp: Stamp) => void;
  /** Whose guards stand at the sights around. */
  guards: readonly Held[];
}

/** Stamps of the real sights of the city. */
export function CityPage({
  city: { stamps, next, onGo, onSeal, guards },
  side,
}: {
  city: City;
  side: PlayerNation | null;
}) {
  const { name, next: goal } = titleOf(stamps.length);
  return (
    <section className="dy-city" aria-label="Печатки міста">
      <h3>
        {name ?? "Печатки міста"}{" "}
        {stamps.length > 0 && <small>{goal === null ? stamps.length : `${stamps.length} з ${goal}`}</small>}
      </h3>
      {stamps.length > 0 && (
        <ul>
          {[...stamps].reverse().map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => onSeal(s)}>
                <SealSign kind={s.kind} size={54} />
                <small>{s.name}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" className="ui-row" onClick={() => onGo(next.place)}>
          <SealSign kind={next.place.kind} own={false} size={38} />
          <span>
            {next.place.name}
            <small>{way(next.metres)}, і тут буде печатка</small>
          </span>
        </button>
      )}
      {side && guards.length > 0 && <CityGuards guards={guards} side={side} onGo={onGo} />}
    </section>
  );
}

/** Whose the city is today, by the sights around; a touch leads to the closest of them. */
function CityGuards({ guards, side, onGo }: { guards: readonly Held[]; side: PlayerNation; onGo: City["onGo"] }) {
  return (
    <div className="dy-guards">
      <h4>Варта міста</h4>
      <ul>
        {guards.map(({ nation, count, nearest }) => (
          <li key={nation} className={nation === side ? "own" : undefined}>
            <button type="button" onClick={() => onGo(nearest)}>
              {nation ? (
                <GuardSign guard={{ nation, strength: count }} own={nation === side} size={36} />
              ) : (
                <span className="gd-free">{count}</span>
              )}
              <small>{nation ? nations[nation] : "без варти"}</small>
            </button>
          </li>
        ))}
      </ul>
    </div>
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
