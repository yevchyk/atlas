import type { DecorView, PlayerNation } from "@atlas/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../battle3d/icons";
import { buildingOf } from "../battle3d/portraits";
import { nations } from "../battle3d/words";
import type { Hour } from "../town3d/hour";
import { type Mark, type Photographer, type Said, type TownHouse, TownView } from "../town3d/TownView";
import { decorOf, signOf } from "../ui/art";
import { Letter } from "../ui/Letter";
import { tell } from "../ui/news";
import { size as letterSize, type Postcard } from "../ui/postcard";
import { big, duration } from "../ui/words";
import { ChosenHouse, type Household } from "./ChosenHouse";
import { Decor, firstPlace } from "./Decor";
import { type Doings, take } from "./doings";
import { GuestList } from "./GuestList";
import { type Move, workNames } from "./HousePanel";
import { Naming } from "./Naming";
import { useNow } from "./now";
import { broughtBy, newGuests, onTable, rememberGuests, whoCame } from "./presents";
import { fresh, remember, thingOf, wordsOf } from "./shelf";
import { advised, affordable, guarded, menAt, type YardHouse, yardOf } from "./yard";

/** So many hammers over the town have a name beside them: the advice comes first, the rest is only marked. */
const named = 3;

export interface CastleTownProps extends Household, Doings {
  /** Whose castle it is; the town remembers what was seen here. */
  name: string;
  nation: PlayerNation;
  /** Client time when `view` came from the server. */
  receivedAt: number;
  message?: string | null;
  /** How often the plates count, milliseconds. */
  every?: number;
  /** How many times faster than the clock the game goes: only a try-out hurries. */
  speed?: number;
  /** The hour over the town; null: as it is outside. */
  hour?: Hour | null;
  /** Begins with a flight round the town. */
  flight?: boolean;
  onWalls?: () => void;
  onList?: () => void;
  onFail?: () => void;
  /** Things of the green; without them nobody can place anything. */
  decor?: DecorView | null;
  onPut?: (thing: string, place: number | null) => void;
  /** Places the owner has been to: they are written on the arrows of the signpost. */
  words?: readonly string[];
  /** Whose name stands on a postcard of the yard. */
  owner?: string;
  /** Goes along with a postcard of the yard: the way in for a friend. */
  invitation?: string;
  /** What the castle is called, and what to do with another name for it. */
  title?: string;
  onName?: (name: string) => void;
  move?: Move | undefined;
}

const nothing: ReadonlyArray<string | null> = [];

function markOf(h: YardHouse, best: ReadonlySet<string>, now: number): { mark: Mark | null; says: string | null } {
  if (h.calls) return { mark: { is: "gold", n: h.gold }, says: `забрати ${h.gold} золота` };
  const men = menAt(h);
  if (men > 0) return { mark: { is: "men", n: men }, says: `забрати бійців: ${men}` };
  if (h.works) {
    const { from, until } = h.works;
    const left = duration(until - now);
    return { mark: { is: "works", left, part: (now - from) / Math.max(1, until - from) }, says: `будується, ${left}` };
  }
  if (h.hurt) return { mark: { is: "hurt" }, says: "пошкоджена" };
  if (h.heroes > 0) return { mark: { is: "hero" }, says: "герой чекає" };
  if (h.work && affordable(h)) {
    return { mark: { is: "build", named: best.has(h.id) }, says: workNames[h.work.what].toLowerCase() };
  }
  return { mark: null, says: null };
}

/** The household of a castle as a town in 3D: a touch on a building opens what it can do. Pure view; actions go up. */
export function CastleTown(p: CastleTownProps) {
  const { view, dwellings, estate, from, known, balances, speed = 1 } = p;
  const clock = useNow(p.every ?? 1000);
  const start = Date.parse(view.now);
  // The clock ticks once a second, so right after an answer it is still a little behind it.
  const now = start + Math.max(0, clock - p.receivedAt) * speed;
  const [chosen, setChosen] = useState<string | null>(null);

  const all = useMemo(
    () => yardOf({ view, dwellings, estate, from, known, purse: balances }),
    [view, dwellings, estate, from, known, balances],
  );
  // The hill has places for the houses of the nation; what was found elsewhere is on the list until it is drawn here.
  const yard = useMemo(
    () => all.filter((h) => !h.fighters || from.dwellings.some((d) => d.id === h.id && d.nation === p.nation)),
    [all, from, p.nation],
  );
  const elsewhere = all.filter((h) => !yard.includes(h)).reduce((sum, h) => sum + menAt(h), 0);
  const best = useMemo(() => {
    const list = advised(yard, view.market.values);
    // The first house for fighters is a gift, and the player says which: only these are named.
    const gifts = list.filter((id) => yard.some((h) => h.id === id && h.work?.gift));
    return new Set(gifts.length > 0 ? gifts : list.slice(0, guarded(yard) ? named : 1));
  }, [yard, view.market.values]);
  const houses = useMemo(
    () =>
      yard.map(
        (h): TownHouse => ({
          id: h.id,
          name: h.name,
          // What lies in the archive has left an empty place.
          level: h.archived ? 0 : h.level,
          most: h.most,
          works: h.works,
          hurt: h.hurt,
          gives: h.archived ? null : h.now,
          ...markOf(h, best, now),
        }),
      ),
    [yard, best, now],
  );

  const house = yard.find((h) => h.id === chosen);

  const { decor, onPut, owner } = p;
  /** The place of the green that is being furnished. */
  const [place, setPlace] = useState<number | null>(null);
  const camera = useRef<Photographer | null>(null);
  const [letter, setLetter] = useState<Postcard | null>(null);
  const [naming, setNaming] = useState(false);
  const openDecor = useCallback(() => {
    if (!decor) return;
    setChosen(null);
    remember(decor, "seen");
    setPlace(firstPlace(decor));
  }, [decor]);
  /** News of the yard waits until there is a yard to look at. */
  const [stands, setStands] = useState(false);
  // Something has been earned since the last time: it is said once.
  const earned = decor && onPut && owner && stands ? fresh(decor, "told")[0] : undefined;
  useEffect(() => {
    const thing = earned ? thingOf(earned) : undefined;
    if (!thing || !decor) return;
    remember(decor, "told");
    tell({
      id: `decor:${thing.id}`,
      sign: <img src={decorOf(thing.id) ?? ""} alt="" />,
      say: thing.name,
      about: thing.memory,
      open: openDecor,
    });
  }, [earned, decor, openDecor]);
  /** The owner has come to the table with the presents. */
  const [atTable, setAtTable] = useState(false);
  const guests = decor?.guests;
  useEffect(() => {
    if (!guests || !owner || !stands) return;
    const came = newGuests(guests);
    if (!came[0]) return;
    rememberGuests(guests);
    const presents = came.some((g) => g.present !== null);
    tell({
      id: `guests:${came[0].at}`,
      sign: <Icon name={presents ? "gift" : "swords"} size={38} />,
      say: `Гості: ${whoCame(came)}`,
      about:
        came.length > 1
          ? presents
            ? "На твоєму столі свіже"
            : "Викликали твоїх на герць"
          : presents
            ? `${broughtBy(came[0])} на твоєму столі`
            : broughtBy(came[0]),
      open: () => setAtTable(true),
    });
  }, [guests, owner, stands]);
  /** A picture of the yard, or of somebody of the town with what they have just said. */
  const send = (said?: Said) => {
    const picture = camera.current?.(letterSize.width, letterSize.height, said?.by);
    if (!picture) return;
    const art = picture.toDataURL("image/jpeg", 0.92);
    const land = nations[p.nation];
    const hall = view.levels["town-hall"] ?? 1;
    setLetter(
      said
        ? { art, says: said.line, title: said.name, lines: [[p.title ?? owner, land].filter(Boolean).join(". ")] }
        : {
            art,
            title: p.title ?? owner ?? land,
            lines: [`${owner && p.title ? owner : "Мій двір"}. ${land}, ратуша ${hall} рівня.`],
          },
    );
  };

  return (
    <TownView
      name={p.name}
      title={p.title}
      nation={p.nation}
      houses={houses}
      now={() => start + (Date.now() - p.receivedAt) * speed}
      chosen={chosen}
      onChoose={setChosen}
      onTake={(id, at) => {
        const h = yard.find((x) => x.id === id);
        if (h && !p.busy) take(h, at, known, p);
      }}
      onWalls={p.onWalls}
      onList={p.onList}
      listed={elsewhere}
      onFail={p.onFail}
      onReady={() => setStands(true)}
      onBorn={(h) =>
        tell({
          now: true,
          sign: <img src={buildingOf(h.id) ?? signOf("house") ?? ""} alt="" />,
          say: h.level > 1 ? `${h.name}: рівень ${h.level}` : `${h.name}: збудовано`,
          about: h.gives ? big(h.gives) : undefined,
        })
      }
      toward={guarded(yard) ? null : [...best][0]}
      hour={p.hour}
      flight={p.flight}
      things={decor?.places ?? nothing}
      words={p.words}
      place={decor ? place : null}
      onPlace={setPlace}
      onTouched={wordsOf}
      onDecor={decor && onPut ? openDecor : undefined}
      presents={guests && onTable(guests)}
      onTable={() => setAtTable(true)}
      atTable={atTable && onTable(guests ?? []).length > 0}
      onGuests={guests && (() => setAtTable(true))}
      waits={decor && place === null ? fresh(decor, "seen").length : 0}
      camera={camera}
      onCard={send}
    >
      {house && (
        <ChosenHouse
          key={house.id}
          {...p}
          house={house}
          now={now}
          doings={p}
          onChoose={setChosen}
          onNaming={p.onName && (() => setNaming(true))}
        />
      )}
      {naming && p.title && p.onName && (
        <Naming
          name={p.title}
          busy={p.busy}
          onName={(name) => {
            p.onName?.(name);
            setNaming(false);
            setChosen(null);
          }}
          onClose={() => setNaming(false)}
        />
      )}
      {decor && onPut && place !== null && (
        <Decor
          view={decor}
          place={place}
          onPlace={setPlace}
          onPut={onPut}
          onLetter={() => send()}
          onClose={() => setPlace(null)}
        />
      )}
      {letter && <Letter card={letter} words={p.invitation} onClose={() => setLetter(null)} />}
      {atTable && guests && !letter && (
        <GuestList guests={guests} onInvite={() => send()} onClose={() => setAtTable(false)} />
      )}
      {p.message && (
        <p className="town-said ui-panel" role="status">
          {p.message}
        </p>
      )}
    </TownView>
  );
}
