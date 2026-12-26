import type { PlayerNation, WallsView } from "@atlas/shared";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../battle3d/icons";
import { TownWait } from "../castle/TownWait";
import { sound } from "../sound/player";
import { decorOf, signOf } from "../ui/art";
import { Levels } from "../ui/Levels";
import { now as heard } from "../ui/news";
import { folkSays, worthSending } from "./folk";
import { type Hour, hourOf } from "./hour";
import { layPlates, type Plate } from "./plates";
import { canDraw, type HouseState, type Speaker, type TagPlace, TownScene } from "./scene";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./town.css";

/** The one thing to say over a building. Where there is nothing to do now, nothing hangs. */
export type Mark =
  /** Lies there and waits to be taken: a touch on the plate takes it. */
  | { is: "gold" | "men"; n: number }
  /** Can be ordered now. The best of them are named, the rest only wear a hammer. */
  | { is: "build"; named: boolean }
  | { is: "hero" }
  | { is: "hurt" }
  | { is: "works"; left: string; part: number };

/** One building as the town shows it. */
export interface TownHouse extends HouseState {
  name: string;
  most: number;
  mark: Mark | null;
  /** The same in words, for those who listen. */
  says?: string | null;
  /** What it gives as it stands: said when it has just been built. */
  gives?: string | null;
}

/** A phone, or a computer that draws in software. */
const weak = () => Math.min(window.innerWidth, window.innerHeight) < 700 || (navigator.hardwareConcurrency ?? 8) <= 4;
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** What lies over the picture, pixels: the purse above with the strip of news, the menu with the two keys below. */
const purse = 62;
const strip = 58;
const menu = 74;
const keys = 62;
/** Words hang over somebody for so long; with a key beside them a little longer. */
const speaking = 4200;
const inviting = 6200;
/** What somebody of the town has said, and who it was. */
export interface Said {
  by: Speaker;
  name: string;
  line: string;
}
/** Takes a picture of the green, or of somebody who speaks. */
export type Photographer = (width: number, height: number, of?: Speaker) => HTMLCanvasElement | null;
/** A touch on the bare ground names everything for so long. */
const naming = 4500;

/** What matters most over the town keeps its place when plates crowd. */
const weights: Record<Mark["is"], number> = { gold: 6e4, men: 5e4, hurt: 4e4, works: 3e4, hero: 2e4, build: 1e4 };

const levelsKey = (name: string) => `atlas.town.${name}`;
/** What the player saw here the last time: whatever has grown since then grows once more before their eyes. */
function seenLevels(name: string): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(levelsKey(name)) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}
function rememberLevels(name: string, houses: readonly HouseState[]): void {
  try {
    localStorage.setItem(levelsKey(name), JSON.stringify(Object.fromEntries(houses.map((h) => [h.id, h.level]))));
  } catch {
    // A private window forgets; nothing breaks.
  }
}
const wallsKey = (name: string) => `atlas.walls.${name}`;
/** The walls as they stood the last time; null for whoever has never been here. */
function seenWalls(name: string): WallsView | null {
  try {
    return JSON.parse(localStorage.getItem(wallsKey(name)) ?? "null") as WallsView | null;
  } catch {
    return null;
  }
}
function rememberWalls(name: string, walls: WallsView): void {
  try {
    localStorage.setItem(wallsKey(name), JSON.stringify(walls));
  } catch {
    // The same.
  }
}
const arrived = new Set<string>();

const pictures: Record<Mark["is"], string> = {
  gold: "res-gold",
  men: "nav-army",
  build: "hammer",
  hurt: "hammer",
  hero: "star",
  works: "time",
};
const Sign = ({ of }: { of: Mark }) => <img src={signOf(pictures[of.is]) ?? ""} alt="" draggable={false} />;

/** The face of a plate: a sign, and the least that must be said with it. */
function Face({ mark, name }: { mark: Mark; name: string }) {
  return (
    <>
      <Sign of={mark} />
      {(mark.is === "gold" || mark.is === "men") && <b>{mark.n.toLocaleString("uk-UA")}</b>}
      {mark.is === "build" && mark.named && <b>{name}</b>}
      {mark.is === "hurt" && <b>Полагодити</b>}
      {mark.is === "hero" && <b>Герой</b>}
      {mark.is === "works" && (
        <span>
          <b>{mark.left}</b>
          <span className="fb-bar">
            <i style={{ width: `${Math.round(Math.min(1, Math.max(0, mark.part)) * 100)}%` }} />
          </span>
        </span>
      )}
    </>
  );
}

/**
 * The town in 3D with labels over the buildings and the camera in the player's hands. It only shows and asks:
 * what a touch on a building opens, the page decides and gives as `children`.
 */
export function TownView(p: {
  /** Whose town it is: what has been seen is remembered under this name. */
  name: string;
  nation: PlayerNation;
  houses: readonly TownHouse[];
  /** The time of the game, milliseconds. */
  now: () => number;
  chosen: string | null;
  onChoose: (id: string | null) => void;
  /** Takes what lies ready there. `from` is the plate that was touched. */
  onTake: (id: string, from: Element) => void;
  onWalls?: (() => void) | undefined;
  /** What stands of the walls. Not said: all there can be. */
  walls?: WallsView | undefined;
  /** New walls have just come out of the ground; `since`: what stood before them. */
  onWalled?: ((since: WallsView) => void) | undefined;
  /** The same buildings as a list, for those who are in a hurry. */
  onList?: (() => void) | undefined;
  /** The one house that is asked for now: the first look at the town takes it in. */
  toward?: string | null | undefined;
  /** What the castle is called: it is written over the town for a while when somebody comes in. */
  title?: string | undefined;
  /** The hour over the town; null: as it is outside. */
  hour?: Hour | null | undefined;
  /** The town begins with a flight round it. */
  flight?: boolean | undefined;
  /** What stands on the green, by place. */
  things: ReadonlyArray<string | null>;
  /** Places the owner has been to, for the signpost. A guest does not get them. */
  words?: readonly string[] | undefined;
  /** The place of the green that is being furnished; `null` when nobody is at it. */
  place: number | null;
  onPlace: (place: number) => void;
  /** Words of a thing that was touched, the next ones every time. */
  onTouched: (thing: string) => { name: string; line: string } | null;
  /** Presents of guests on the table, the latest first. */
  presents?: readonly string[] | undefined;
  /** The table was touched. */
  onTable?: (() => void) | undefined;
  /** The eye stays at the table while this is true. */
  atTable?: boolean | undefined;
  /** Who has come to see the yard, and the way to call a friend. */
  onGuests?: (() => void) | undefined;
  /** Opens the things of the green. `waits`: so many of them the player has not seen yet. */
  onDecor?: (() => void) | undefined;
  waits?: number | undefined;
  /** Gets a way to photograph the town for a postcard. */
  camera?: RefObject<Photographer | null> | undefined;
  /** Makes a postcard of somebody and their words. */
  onCard?: ((said: Said) => void) | undefined;
  /** A house has just grown before the player's eyes. */
  onBorn?: ((house: TownHouse) => void) | undefined;
  /** This device cannot draw the town. */
  onFail?: (() => void) | undefined;
  /** The town stands before the player's eyes, the flight over it is done. */
  onReady?: (() => void) | undefined;
  /** Another page lies over the town: it stands still until somebody comes back. */
  away?: boolean | undefined;
  /** What was touched, in full: a panel from below. */
  children?: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<TownScene | null>(null);
  /** The house the eye went to by itself: it goes back when the news is over. */
  const looked = useRef<string | null>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const sizes = useRef(new Map<string, { w: number; h: number; small: boolean }>());
  const live = useRef(p);
  live.current = p;
  /** 0..1 while the town is being built in memory, null when it is there. */
  const [share, setShare] = useState<number | null>(0);
  const [flying, setFlying] = useState(false);
  /** The name of the castle that has been shown already: once for everybody who comes in, and once for a new name. */
  const [titled, setTitled] = useState<string | undefined>();
  /** Every building wears its name for a moment. */
  const [names, setNames] = useState(false);
  /** The house that has just grown: the eye rests on it for a while. */
  const [news, setNews] = useState<{ of: string } | null>(null);
  /** Words over a thing of the green (`by` is its place), over the head of somebody who has been touched or over a roof. */
  const [said, setSaid] = useState<(Said & { at: number }) | null>(null);
  const speaks = useRef<Speaker | null>(null);
  speaks.current = said?.by ?? null;
  const bubble = useRef<HTMLDivElement>(null);
  const hour = p.hour ?? hourOf(new Date());
  const first = useRef({ hour, names });
  first.current.names = names;

  // biome-ignore lint/correctness/useExhaustiveDependencies: the scene is made once for a town, the rest comes to it
  useEffect(() => {
    const box = host.current;
    if (!box) return;
    let frame = 0;
    let gone = false;
    // A canvas of its own for every scene: a used one keeps its dead context.
    const canvas = document.createElement("canvas");
    canvas.className = "fb-canvas";
    canvas.setAttribute("aria-hidden", "true");
    box.append(canvas);
    const plain = weak();
    let s: TownScene;
    try {
      s = new TownScene({ canvas, nation: p.nation, hour: first.current.hour, plain, now: () => live.current.now() });
    } catch {
      canvas.remove();
      live.current.onFail?.();
      return;
    }
    scene.current = s;
    s.toward = live.current.toward ?? null;
    const measure = () => {
      const { width, height } = box.getBoundingClientRect();
      if (width > 0 && height > 0) s.resize(width, height, Math.min(window.devicePixelRatio || 1, plain ? 1.75 : 2));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    if (still()) s.camera.drift = 0;

    let last = performance.now();
    const turn = (at: number) => {
      frame = requestAnimationFrame(turn);
      if (document.hidden || live.current.away) {
        last = at;
        return;
      }
      // Nobody touches a phone: half of the frames are enough, and it stays cool.
      if (plain && s.camera.quiet && at - last < 30) return;
      const dt = Math.min(0.1, (at - last) / 1000);
      last = at;
      s.frame(dt);
      const by = speaks.current;
      const over = by === null ? null : typeof by === "number" ? s.over(by) : s.overHead(by);
      const paper = bubble.current?.firstElementChild;
      if (over && bubble.current && paper) {
        // The key of the postcard hangs over the corner.
        const half = paper.clientWidth / 2 + (live.current.onCard ? 20 : 6);
        const x = Math.max(half, Math.min(box.clientWidth - half, over.x));
        // The words hang under the purse and the strip of news, however tall they are.
        const y = Math.max(purse + (heard() ? strip : 0) + paper.clientHeight + 14, over.y);
        bubble.current.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      }
      sound.hum("wind", 0.12);
    };
    const { name } = live.current;
    const seen = seenLevels(name);
    // First as it was the last time, then everything new.
    const before = live.current.houses.map((h): HouseState => {
      const old = seen[h.id];
      return old !== undefined && old < h.level ? { ...h, level: old, works: null } : h;
    });
    s.onPick = (id) => {
      setSaid(null);
      // The bare ground answers too: back to the whole town, and what is what.
      if (!id && !live.current.chosen) {
        s.focus(null);
        setNames(true);
      }
      live.current.onChoose(id);
    };
    s.onPlace = (place) => {
      if (live.current.place !== null) {
        live.current.onPlace(place);
        return;
      }
      const thing = live.current.things[place];
      const words = thing ? live.current.onTouched(thing) : null;
      if (!words) return;
      if (live.current.chosen) live.current.onChoose(null);
      s.visit(place);
      setSaid({ by: place, ...words, at: performance.now() });
    };
    s.onSomebody = (somebody) => {
      const words = folkSays(somebody.who, live.current.nation, s.hour === "night");
      if (!words) return;
      setSaid({ by: somebody, ...words, at: performance.now() });
    };
    s.onHome = (roof) => {
      const words = folkSays("window", live.current.nation, s.hour === "night");
      if (!words) return;
      if (live.current.chosen) live.current.onChoose(null);
      setSaid({ by: roof, ...words, at: performance.now() });
    };
    if (import.meta.env.DEV) Object.assign(window, { atlasTown: s });
    if (live.current.camera)
      live.current.camera.current = (w, h, of) =>
        (of === undefined ? scene.current?.snap(w, h) : scene.current?.portrait(of, w, h)) ?? null;
    s.onTags = (list) => place(list, box.clientWidth, box.clientHeight);
    s.onBorn = (id) => {
      const h = live.current.houses.find((x) => x.id === id);
      if (!h) return;
      sound.play("horn", { volume: 0.4 });
      setNames(false);
      setNews({ of: id });
      live.current.onBorn?.(h);
    };
    s.onTable = () => live.current.onTable?.();
    s.write(live.current.words ?? []);
    if (live.current.walls) s.recall(seenWalls(name) ?? live.current.walls);
    s.prepare(before, live.current.things, live.current.presents ?? [], (x) => !gone && setShare(x))
      .then(() => {
        if (gone) return;
        setShare(null);
        frame = requestAnimationFrame(turn);
        const show = () => {
          setFlying(false);
          grow();
          // Whoever has never been here is told what is what.
          if (Object.keys(seen).length === 0) setNames(true);
        };
        if (live.current.flight) {
          arrived.add(name);
          setFlying(true);
          s.tour(show);
        } else if (arrived.has(name) || still()) show();
        else {
          arrived.add(name);
          setFlying(true);
          s.arrive(show);
        }
      })
      .catch(() => {
        if (!gone) live.current.onFail?.();
      });
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      watch.disconnect();
      sound.hush();
      s.dispose();
      canvas.remove();
      scene.current = null;
    };
  }, [p.nation, p.name]);

  /** Gives the scene the houses as they are now. A house that has grown calls the camera. */
  const grow = () => {
    const s = scene.current;
    const { houses, chosen, name } = live.current;
    if (!s) return;
    const born = s.sync(houses);
    rememberLevels(name, houses);
    const one = born.at(-1);
    if (!one) return;
    sound.play("breach", { volume: 0.3, rate: 0.7 });
    if (!chosen && !s.camera.flying) {
      s.focus(one);
      looked.current = one;
    }
  };
  const ready = share === null && !flying;
  /** The hand is busy over the green or over the table: nothing hangs over them. */
  const arranging = p.place !== null || Boolean(p.atTable);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `grow` reads what is live
  useEffect(() => {
    if (ready) grow();
  }, [p.houses, ready]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the scene asks for the walls only when they have changed
  useEffect(() => {
    const s = scene.current;
    if (!ready || !s || !p.walls) return;
    const since = seenWalls(p.name);
    const more = s.setWalls(p.walls);
    rememberWalls(p.name, p.walls);
    if (!more || !since) return;
    sound.play("breach", { volume: 0.3, rate: 0.7 });
    p.onWalled?.(since);
    if (p.chosen || s.camera.flying) return;
    s.toGate();
    looked.current = "walls";
    setNews({ of: "walls" });
  }, [p.walls, ready]);

  useEffect(() => {
    if (ready) live.current.onReady?.();
  }, [ready]);
  useEffect(() => {
    if (ready) scene.current?.setThings(p.things);
  }, [p.things, ready]);
  const presents = p.presents?.join() ?? "";
  useEffect(() => {
    if (ready) scene.current?.setPresents(presents ? presents.split(",") : []);
  }, [presents, ready]);
  const talk = p.onCard ? inviting : speaking;
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => {
      setSaid(null);
      scene.current?.camera.back();
    }, talk);
    return () => clearTimeout(t);
  }, [said, talk]);

  // The panel covers a part of the picture: the chosen building moves into what is left.
  useEffect(() => {
    const s = scene.current;
    if (!s || share !== null) return;
    const shelf = arranging ? root.current?.querySelector(".yd, .ui-sheet-box") : null;
    if (shelf) {
      setSaid(null);
      const lie = () => {
        const { width, height } = shelf.getBoundingClientRect();
        const beside = (root.current?.clientWidth ?? 0) >= 640;
        s.camera.aside = beside ? width : 0;
        s.camera.covered = beside ? -purse : height - purse;
      };
      lie();
      const watch = new ResizeObserver(lie);
      watch.observe(shelf);
      return () => watch.disconnect();
    }
    if (!p.chosen) {
      if (!looked.current && !s.camera.flying) s.focus(null);
      s.camera.aside = 0;
      s.camera.covered = menu + keys - purse;
      return;
    }
    looked.current = null;
    setNames(false);
    s.focus(p.chosen);
    const sheet = root.current?.querySelector(".hp");
    const panel = () => {
      const box = sheet?.getBoundingClientRect();
      const beside = (root.current?.clientWidth ?? 0) >= 640;
      s.camera.aside = beside ? (box?.width ?? 0) : 0;
      s.camera.covered = beside ? menu - purse : menu + (box?.height ?? 0) - purse;
    };
    panel();
    if (!sheet) return;
    const watch = new ResizeObserver(panel);
    watch.observe(sheet);
    return () => watch.disconnect();
  }, [p.chosen, share, arranging]);
  useEffect(() => {
    if (share === null) scene.current?.arrange(p.place);
  }, [p.place, share]);
  useEffect(() => {
    if (ready && p.atTable) scene.current?.toTable();
  }, [p.atTable, ready]);

  useEffect(() => {
    if (share === null) scene.current?.setHour(hour);
  }, [hour, share]);
  useEffect(() => {
    if (scene.current) scene.current.toward = p.toward ?? null;
  }, [p.toward]);
  useEffect(() => {
    if (!news) return;
    const t = setTimeout(() => {
      setNews(null);
      if (looked.current && !live.current.chosen) scene.current?.focus(null);
      looked.current = null;
    }, 4200);
    return () => clearTimeout(t);
  }, [news]);
  useEffect(() => {
    if (!names) return;
    const t = setTimeout(() => setNames(false), naming);
    return () => clearTimeout(t);
  }, [names]);

  // Labels change their size only together with their words.
  useLayoutEffect(() => {
    for (const [id, el] of labels.current) {
      const old = sizes.current.get(id);
      const full = el.firstElementChild as HTMLElement | null;
      sizes.current.set(id, { w: full?.offsetWidth ?? 80, h: full?.offsetHeight ?? 30, small: old?.small ?? false });
    }
  });

  /** Hangs the plates over the roofs; what waits beyond the edge of the picture is pointed at from the edge. */
  const place = (list: TagPlace[], wide: number, high: number) => {
    const { houses, chosen } = live.current;
    const { names } = first.current;
    const s = scene.current;
    const low = high - (chosen && s ? s.camera.covered + purse : menu + keys) - 4;
    const right = wide - (chosen && s ? s.camera.aside : 0);
    const roof = purse + (heard() ? strip : 0);
    const plates: Plate[] = [];
    const beyond = new Map<string, "left" | "right">();
    for (const t of list) {
      const size = sizes.current.get(t.id);
      const mark = houses.find((x) => x.id === t.id)?.mark ?? null;
      // The panel says all about the chosen one.
      if (!size || !t.ahead || t.id === chosen || t.y <= roof || t.y >= low || !(names || mark)) continue;
      const edge = t.x < 8 ? "left" : t.x > right - 8 ? "right" : null;
      if (edge) {
        // Beyond the edge only what is worth turning to is pointed at.
        if (!mark || chosen || (mark.is === "build" ? !mark.named : names)) continue;
        beyond.set(t.id, edge);
      }
      const named = mark?.is === "build" && mark.named ? 5e3 : 0;
      plates.push({
        id: t.id,
        x: t.x,
        y: t.y,
        w: size.w,
        h: size.h,
        // What stands in the picture has its place; what is pointed at from the edge can move aside.
        weight: (mark ? weights[mark.is] + named : 0) - t.away - (edge ? 1e5 : 0),
        small: size.small,
        moves: names || edge !== null,
        sign: !names,
      });
    }
    const things = live.current.things.flatMap((thing, i) => (thing && s?.over(i)) || []);
    const spots = layPlates(plates, { right, top: roof, low }, things);
    for (const t of list) {
      const el = labels.current.get(t.id);
      const size = sizes.current.get(t.id);
      if (!el || !size) continue;
      const spot = spots.get(t.id);
      el.classList.toggle("off", !spot);
      size.small = !spot || spot.mini;
      if (!spot) continue;
      el.classList.toggle("mini", spot.mini);
      const edge = beyond.get(t.id);
      if (edge) el.dataset.beyond = edge;
      else delete el.dataset.beyond;
      el.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px)`;
      el.style.zIndex = String(Math.round(1000 - t.away));
    }
  };

  return (
    <section
      ref={root}
      className={`town ${flying ? "flying" : ""} ${share === null ? "" : "loading"} ${p.chosen ? "asked" : ""} ${arranging ? "arranging" : ""}`}
      aria-label="Місто"
      hidden={p.away}
    >
      <div ref={host} className="town-scene" />
      <div className={`town-labels ${names ? "named" : ""}`}>
        {p.houses
          .filter((h) => canDraw(h.id))
          .map((h) => (
            <button
              key={h.id}
              ref={(el) => {
                if (el) labels.current.set(h.id, el);
                else labels.current.delete(h.id);
              }}
              type="button"
              className={`town-label off ${names && h.mark?.is !== "build" ? "is-name" : `is-${h.mark?.is ?? "none"}`}`}
              aria-label={h.says ? `${h.name}: ${h.says}` : h.name}
              onClick={(e) => {
                if (!names && (h.mark?.is === "gold" || h.mark?.is === "men")) p.onTake(h.id, e.currentTarget);
                else p.onChoose(h.id);
              }}
            >
              <span className="town-label-full">
                {names && h.mark?.is === "build" ? (
                  // What there is enough for keeps its hammer among the names.
                  <Face mark={{ ...h.mark, named: true }} name={h.name} />
                ) : names || !h.mark ? (
                  <>
                    <b>{h.name}</b>
                    <Levels level={h.level} most={h.most} />
                  </>
                ) : (
                  <Face mark={h.mark} name={h.name} />
                )}
              </span>
              <span className="town-label-mini">{h.mark && !names && <Sign of={h.mark} />}</span>
            </button>
          ))}
      </div>
      {p.title && p.title !== titled && share === null && !p.chosen && !arranging && (
        <h1 className="town-title" key={p.title} onAnimationEnd={() => setTitled(p.title)}>
          {p.title}
        </h1>
      )}
      {said && (!arranging || typeof said.by !== "number") && (
        <div ref={bubble} className="yd-said" key={said.at} role="status">
          <p className="ui-panel">
            <b>{said.name}</b>
            <span>{said.line}</span>
            {p.onCard && worthSending(said.line) && (
              <button
                type="button"
                className="fb-round"
                aria-label="Листівка з цими словами"
                onClick={() => p.onCard?.(said)}
              >
                <img src={decorOf("postcard") ?? ""} alt="" height={22} />
              </button>
            )}
          </p>
        </div>
      )}
      {share === null && !p.chosen && !arranging && (p.onWalls || p.onDecor || p.onList) && (
        <div className="town-keys">
          {p.onWalls && (
            <button type="button" className="fb-quiet" onClick={p.onWalls}>
              <Icon name="gate" size={28} />
              Мури
            </button>
          )}
          {p.onDecor && (
            <button type="button" className="fb-quiet" onClick={p.onDecor}>
              <img src={decorOf("stork") ?? ""} alt="" height={34} />
              Прикраси
              {(p.waits ?? 0) > 0 && <i className="town-waits">{p.waits}</i>}
            </button>
          )}
          {p.onGuests && (
            <button type="button" className="fb-quiet" onClick={p.onGuests}>
              <Icon name="letter" size={28} />
              Гості
            </button>
          )}
          {p.onList && (
            <button type="button" className="fb-quiet" onClick={p.onList}>
              <Icon name="ledger" size={28} />
              Списком
            </button>
          )}
        </div>
      )}
      {flying && <p className="town-hint">Торкнись, щоб зупинити політ</p>}
      {share !== null && <TownWait share={share} />}
      {p.children}
    </section>
  );
}
