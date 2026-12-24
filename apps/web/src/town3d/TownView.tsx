import type { PlayerNation } from "@atlas/shared";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../battle3d/icons";
import { sound } from "../sound/player";
import { Levels } from "../ui/HouseTile";
import { canDraw, type HouseState, type TagPlace, TownScene } from "./scene";
import { type Hour, hourOf } from "./sky";
import "../battle3d/battle3d.css";
import "../ui/ui.css";
import "./town.css";

/** One building as its label shows it. */
export interface TownHouse extends HouseState {
  name: string;
  most: number;
  /** One short line about now: how long it is being built, what is wrong. */
  note?: string | null;
  /** 0..1: how far the work is. */
  part?: number | null;
  /** How many wait to be picked up. */
  ready?: number;
  /** The next level can begin at once. */
  can?: boolean;
}

/** A phone, or a computer that draws in software. */
const weak = () => Math.min(window.innerWidth, window.innerHeight) < 700 || (navigator.hardwareConcurrency ?? 8) <= 4;
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** The menu under the thumb hides this much of the picture, pixels; the middle of the view is above it. */
const menu = 74;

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
const arrived = new Set<string>();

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
  onWalls?: (() => void) | undefined;
  /** The same buildings as a list, for those who are in a hurry. */
  onList?: (() => void) | undefined;
  /** One thing worth doing right now, at hand without opening anything. */
  quick?: ReactNode;
  /** This device cannot draw the town. */
  onFail?: (() => void) | undefined;
  /** What was touched, in full: a panel from below. */
  children?: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<TownScene | null>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const sizes = useRef(new Map<string, { w: number; h: number; mini: boolean }>());
  const live = useRef(p);
  live.current = p;
  /** 0..1 while the town is being built in memory, null when it is there. */
  const [share, setShare] = useState<number | null>(0);
  const [flying, setFlying] = useState(false);
  const [near, setNear] = useState(false);
  const [hour, setHour] = useState<Hour>(() => hourOf(new Date()));
  const [news, setNews] = useState<string | null>(null);
  const first = useRef({ hour });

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
      if (document.hidden) {
        last = at;
        return;
      }
      // Nobody touches a phone: half of the frames are enough, and it stays cool.
      if (plain && s.camera.quiet && at - last < 30) return;
      const dt = Math.min(0.1, (at - last) / 1000);
      last = at;
      s.frame(dt);
      sound.hum("wind", 0.12);
    };
    const { name } = live.current;
    const seen = seenLevels(name);
    // First as it was the last time, then everything new.
    const before = live.current.houses.map((h): HouseState => {
      const old = seen[h.id];
      return old !== undefined && old < h.level ? { ...h, level: old, works: null } : h;
    });
    s.onPick = (id) => live.current.onChoose(id);
    s.onTags = (list) => place(list, box.clientWidth, live.current.chosen);
    s.onBorn = (id) => {
      const h = live.current.houses.find((x) => x.id === id);
      if (!h) return;
      sound.play("horn", { volume: 0.4 });
      setNews(h.level > 1 ? `${h.name}: рівень ${h.level}` : `${h.name}: збудовано`);
    };
    s.prepare(before, (x) => !gone && setShare(x))
      .then(() => {
        if (gone) return;
        setShare(null);
        frame = requestAnimationFrame(turn);
        const show = () => {
          setFlying(false);
          grow();
        };
        if (arrived.has(name) || still()) show();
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
      setNear(true);
    }
  };
  const ready = share === null && !flying;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `grow` reads what is live
  useEffect(() => {
    if (ready) grow();
  }, [p.houses, ready]);

  // The panel covers a part of the picture: the chosen building moves into what is left.
  useEffect(() => {
    const s = scene.current;
    if (!s || share !== null) return;
    if (!p.chosen) {
      s.release();
      const tall = (root.current?.clientHeight ?? 0) > (root.current?.clientWidth ?? 0) * 1.25;
      s.camera.aside = 0;
      // On a phone the buttons take the corner too.
      s.camera.covered = menu + (tall ? 40 : 0);
      return;
    }
    s.focus(p.chosen);
    setNear(true);
    const sheet = root.current?.querySelector(".ui-sheet-box");
    const panel = () => {
      const box = sheet?.getBoundingClientRect();
      const wide = (root.current?.clientWidth ?? 0) > 860;
      s.camera.aside = wide ? (box?.width ?? 0) : 0;
      s.camera.covered = wide ? menu : (box?.height ?? 0);
    };
    panel();
    if (!sheet) return;
    const watch = new ResizeObserver(panel);
    watch.observe(sheet);
    return () => watch.disconnect();
  }, [p.chosen, share]);

  useEffect(() => {
    if (share === null) scene.current?.setHour(hour);
  }, [hour, share]);
  useEffect(() => {
    if (!news) return;
    const t = setTimeout(() => setNews(null), 4200);
    return () => clearTimeout(t);
  }, [news]);

  // Labels change their size only together with their words.
  useLayoutEffect(() => {
    for (const [id, el] of labels.current) {
      const old = sizes.current.get(id);
      const full = el.firstElementChild as HTMLElement | null;
      const size = { w: full?.offsetWidth ?? 80, h: full?.offsetHeight ?? 30, mini: old?.mini ?? false };
      sizes.current.set(id, size);
      el.style.setProperty("--half", `${size.w / 2}px`);
    }
  });

  /** Hangs the labels over the buildings. Where they would lie on each other, the less urgent one shrinks. */
  const place = (list: TagPlace[], wide: number, chosen: string | null) => {
    const { houses } = live.current;
    const weight = (t: TagPlace) => {
      const h = houses.find((x) => x.id === t.id);
      return (t.id === chosen ? 1e6 : 0) + (h?.works ? 4e4 : 0) + (h?.ready ? 3e4 : 0) + (h?.hurt ? 2e4 : 0) - t.away;
    };
    const taken: Array<readonly [number, number, number, number]> = [];
    // The buttons of the view stand in a corner: labels step aside.
    const tools = root.current?.querySelector<HTMLElement>(".town-tools");
    const right = (tools?.offsetLeft ?? 0) > wide / 2;
    for (const t of [...list].sort((a, b) => weight(b) - weight(a))) {
      const el = labels.current.get(t.id);
      const size = sizes.current.get(t.id);
      if (!el || !size) continue;
      const shown = t.shown && (!chosen || chosen === t.id);
      el.classList.toggle("off", !shown);
      if (!shown) continue;
      const beside = tools && t.y + size.h > tools.offsetTop && t.y < tools.offsetTop + tools.offsetHeight;
      const from = beside && !right ? tools.offsetLeft + tools.offsetWidth : 0;
      const to = beside && right ? tools.offsetLeft : wide;
      const x = Math.min(to - size.w / 2 - 6, Math.max(from + size.w / 2 + 6, t.x));
      // A label that has just shrunk wants more room before it opens again: nothing blinks.
      const gap = size.mini ? 9 : 1;
      const [l, r, up, low] = [x - size.w / 2 - gap, x + size.w / 2 + gap, t.y - gap, t.y + size.h + gap];
      const mini = taken.some(([a, b, c, d]) => l < b && r > a && up < d && low > c);
      if (!mini) taken.push([l, r, up, low]);
      size.mini = mini;
      el.classList.toggle("mini", mini);
      el.style.transform = `translate(${(mini ? t.x : x).toFixed(1)}px, ${t.y.toFixed(1)}px)`;
      el.style.zIndex = String(Math.round(1000 - t.away));
    }
  };

  const whole = () => {
    p.onChoose(null);
    scene.current?.focus(null);
    setNear(false);
  };
  const tour = () => {
    const s = scene.current;
    if (!s) return;
    p.onChoose(null);
    setNear(false);
    setFlying(true);
    s.tour(() => {
      setFlying(false);
      setNear(true);
    });
  };
  const order: readonly Hour[] = ["morning", "day", "evening", "night"];
  const hourNames: Record<Hour, string> = { morning: "Ранок", day: "День", evening: "Вечір", night: "Ніч" };

  return (
    <section
      ref={root}
      className={`town ${flying ? "flying" : ""} ${share === null ? "" : "loading"} ${p.chosen ? "asked" : ""}`}
      aria-label="Місто"
    >
      <div ref={host} className="town-scene" />
      <div className="town-labels">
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
              className={`town-label off ${h.level === 0 && !h.works ? "empty" : ""} ${h.hurt ? "bad" : ""}`}
              aria-haspopup="dialog"
              onClick={() => p.onChoose(h.id)}
            >
              <span className="town-label-full ui-plate">
                <b>{h.name}</b>
                <span className="town-label-line">
                  <Levels level={h.level} most={h.most} />
                  {h.note ? <small>{h.note}</small> : h.can && <i className="town-can" />}
                </span>
                {h.part != null && (
                  <span className="fb-bar">
                    <i style={{ width: `${Math.round(Math.min(1, Math.max(0, h.part)) * 100)}%` }} />
                  </span>
                )}
              </span>
              <span className="town-label-mini" />
              {(h.ready ?? 0) > 0 && <span className="ui-seal">{h.ready}</span>}
            </button>
          ))}
      </div>
      {news && (
        <p className="town-news ui-panel" role="status">
          {news}
        </p>
      )}
      {share === null && (
        <div className="town-tools">
          <button type="button" onClick={tour}>
            <span className="fb-round">
              <Icon name="bird" size={26} />
            </span>
            Обліт
          </button>
          {near && (
            <button type="button" onClick={whole}>
              <span className="fb-round">
                <Icon name="house" size={24} />
              </span>
              Усе місто
            </button>
          )}
          {p.onWalls && (
            <button type="button" onClick={p.onWalls}>
              <span className="fb-round">
                <Icon name="gate" size={24} />
              </span>
              Мури
            </button>
          )}
          <button
            type="button"
            onClick={() => setHour(order[(order.indexOf(hour) + 1) % order.length] as Hour)}
            aria-label={`Пора дня: ${hourNames[hour]}`}
          >
            <span className="fb-round">
              <Icon name={hour === "night" ? "moon" : "sun"} size={24} />
            </span>
            {hourNames[hour]}
          </button>
          {p.onList && (
            <button type="button" onClick={p.onList}>
              <span className="fb-round">
                <Icon name="menu" size={24} />
              </span>
              Списком
            </button>
          )}
        </div>
      )}
      {share === null && p.quick && <div className="town-quick">{p.quick}</div>}
      {flying && <p className="town-hint">Торкнись, щоб зупинити політ</p>}
      {share !== null && (
        <div className="town-wait" role="status">
          <p>Заходимо у місто…</p>
          <span className="fb-bar">
            <i style={{ width: `${Math.round(share * 100)}%` }} />
          </span>
        </div>
      )}
      {p.children}
    </section>
  );
}
