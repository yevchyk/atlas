import {
  type FieldEvent,
  type FieldOrder,
  type FieldSide,
  type FieldStage,
  type FieldView,
  fightersOf,
  formatOf,
  giftOf,
  isGifted,
  otherSide,
  type Squad,
  type Stance,
  type StrategyId,
  spellCost,
  strategyIds,
  strengthLeft,
} from "@atlas/battle/field";
import { type FieldMap, type SpellId, type Troop, troopClassIds } from "@atlas/shared";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sound } from "../sound/player";
import { SoundSwitch } from "../sound/SoundSwitch";
import { usePageStill } from "../ui/still";
import { Scars, Stripes, traitOf } from "./band";
import type { TapInfo } from "./camera";
import { type Chance, chanceOf } from "./chance";
import { type Roster, veterans } from "./data";
import type { FieldGame, LogLine } from "./game";
import { Icon } from "./icons";
import { MiniMap } from "./MiniMap";
import type { Way } from "./marks";
import { Opening } from "./Opening";
import { Result } from "./Result";
import { Strength } from "./Scale";
import { beginning, follow, type Hint, lessonNow, lessons } from "./school/lessons";
import { Teacher } from "./school/Teacher";
import { Tags } from "./tags";
import { span, time } from "./time";
import { FieldScene, sideColors } from "./view";
import { leftToBreak } from "./why";
import { doctrines, doing, type News, newsOf, problems, stances } from "./words";
import "./battle3d.css";

const speeds = [1, 2, 4] as const;
/** Seconds: a tick of a replay, and the whole of it at most. */
const SHOT = 0.55;
const REPLAY = 12;

/** The middle of some places of the field, metres from its centre. */
function middleOf(places: readonly { x: number; y: number }[], half: number): { x: number; y: number } | null {
  if (places.length === 0) return null;
  const mean = (of: "x" | "y") => places.reduce((sum, p) => sum + p[of], 0) / places.length / 100 - half;
  return { x: mean("x"), y: mean("y") };
}

/** A phone, or a computer that draws in software: plainer figures and fewer trees. */
const weak = () => Math.min(window.innerWidth, window.innerHeight) < 700 || (navigator.hardwareConcurrency ?? 8) <= 4;

interface Props {
  map: FieldMap;
  scenario: FieldStage;
  roster: Roster;
  game: FieldGame;
  onLeave: () => void;
  /** The same battle once more; not for battles that cost fighters. */
  onAgain?: () => void;
  /** The first battle: somebody leads the player through it by the hand. */
  school?: boolean;
  /** What the way out of a finished battle is called. */
  next?: string;
}

export function FieldBattle({ map, scenario, roster, game, onLeave, onAgain, school = false, next }: Props) {
  const { rules, troops } = roster.context;
  usePageStill();
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  /** Icons for the labels on the field, which live outside React. */
  const sprites = useRef<HTMLDivElement>(null);
  const scene = useRef<FieldScene | null>(null);
  const tags = useRef<Tags | null>(null);
  const [view, setView] = useState<FieldView>(game.view);
  const [progress, setProgress] = useState<{ share: number; what: "city" | "army" } | null>({ share: 0, what: "city" });
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [group, setGroup] = useState(false);
  const [aim, setAim] = useState<SpellId | null>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [paused, setPaused] = useState(game.paused);
  const [auto, setAuto] = useState(game.auto);
  const [rush, setRush] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad: boolean; key: number } | null>(null);
  const [news, setNews] = useState<Array<News & { key: number }>>([]);
  const [peek, setPeek] = useState<string | null>(null);
  const [missed, setMissed] = useState<readonly LogLine[]>(game.missed);
  const [trouble, setTrouble] = useState<string | null>(null);
  /** What was missed is being shown on the field; nothing can be ordered meanwhile. */
  const [replaying, setReplaying] = useState(false);
  const stopReplay = useRef<(() => void) | null>(null);
  const { side } = game;

  /** How far the lesson has come; everything is learned from the start where there is none. */
  const [course, setCourse] = useState(school ? beginning : { at: lessons.length, since: null });
  const [given, setGiven] = useState<readonly FieldOrder[]>([]);
  const teaching = course.at < lessons.length && view.phase !== "over";
  const lesson = teaching ? lessonNow(course, { view, side, rules, chosen, aim, given }) : null;
  useEffect(() => {
    if (teaching) setCourse((now) => follow(now, { view, side, rules, chosen, aim, given }));
  }, [teaching, view, side, rules, chosen, aim, given]);

  // Things the frame loop and the finger handlers read: always the latest, never a reason to redraw.
  const live = useRef({ chosen, group, aim, speed, paused, rush, teaching, hold: false });
  live.current = { chosen, group, aim, speed, paused, rush, teaching, hold: lesson?.hold ?? false };

  const say = useCallback((text: string, bad = false) => setToast({ text, bad, key: Math.random() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const give = useCallback(
    (order: FieldOrder): boolean => {
      const problem = game.order(order);
      if (problem) {
        say(problems[problem], true);
        sound.shake([15, 50, 15]);
        return false;
      }
      sound.play("order");
      learnOrder();
      sound.shake(12);
      // A joint order is given to these squads once: the next finger on a squad chooses only that one.
      if (order.type === "move" || order.type === "attack" || order.type === "disengage") setGroup(false);
      // What is done at once is seen on the field; words are for an order that has to wait.
      if (game.online && game.nextIn > 3) say(`Наказ віддано, рушать за ${time(game.nextIn)}`);
      setView(game.view);
      if (live.current.teaching) setGiven((all) => [...all, order]);
      return true;
    },
    [game, say],
  );

  const select = useCallback(
    (id: string) => {
      setPeek(null);
      setAim(null);
      const { group: joint, chosen: now } = live.current;
      if (!joint) setChosen(now.length === 1 && now[0] === id ? [] : [id]);
      else if (now.includes(id)) setChosen(now.filter((x) => x !== id));
      else if (now.length < rules.command.groupMax) setChosen([...now, id]);
      else say(`Разом ходить не більше ${rules.command.groupMax} загонів`, true);
    },
    [rules, say],
  );

  /** Until when the eye stays where a spell has fallen. */
  const watched = useRef(0);
  /** Own squads on their way to a blow. */
  const sent = useRef(new Map<string, true>());
  /** Enemies fallen in the fire that still burns. */
  const burned = useRef(0);

  /** A spell is worth seeing: the eye goes to where it falls. */
  const show = useCallback(
    (at: { x: number; y: number }) => {
      watched.current = Date.now() + WATCH_MS;
      scene.current?.camera.look(at.x / 100 - map.size / 200, at.y / 100 - map.size / 200);
    },
    [map],
  );

  /** A finger on a squad, on its label or on its card. */
  const touchSquad = useCallback(
    (id: string) => {
      const squad = game.view.squads.find((s) => s.id === id);
      if (!squad || stopReplay.current) return;
      const { aim: spell, chosen: mine } = live.current;
      if (spell) {
        const rule = rules.spells[spell];
        if (rule?.aim === "own-squad") {
          if (give({ type: "cast", spell, squad: id })) setAim(null);
        } else if (rule?.aim === "hero") {
          if (give({ type: "cast", spell })) setAim(null);
        } else if (give({ type: "cast", spell, at: { x: squad.x, y: squad.y } })) {
          setAim(null);
          show(squad);
        }
        return;
      }
      if (game.watching) setPeek((now) => (now === id ? null : id));
      else if (squad.side === side) select(id);
      else if (mine.length > 0 && game.phase === "fight") give({ type: "attack", squads: mine, target: id });
      else setPeek((now) => (now === id ? null : id));
    },
    [game, side, rules, give, select, show],
  );

  /** A finger on a card: a spell for a place on the field is put away, the card chooses its squad. */
  const touchCard = useCallback(
    (id: string) => {
      const { aim: spell } = live.current;
      if (spell && rules.spells[spell]?.aim !== "own-squad") select(id);
      else touchSquad(id);
    },
    [rules, select, touchSquad],
  );

  const touchGround = useCallback(
    (tap: TapInfo) => {
      if (!tap.ground || stopReplay.current) return;
      const half = map.size / 200;
      const at = { x: Math.round((tap.ground.x + half) * 100), y: Math.round((tap.ground.z + half) * 100) };
      if (at.x < 0 || at.y < 0 || at.x >= map.size || at.y >= map.size) return;
      const { aim: spell, chosen: mine } = live.current;
      if (spell) {
        const rule = rules.spells[spell];
        if (rule?.aim === "own-squad") say("Вибери свій загін", true);
        else if (rule?.aim === "hero" && give({ type: "cast", spell })) setAim(null);
        else if (give({ type: "cast", spell, at })) {
          setAim(null);
          show(at);
        }
        return;
      }
      if (mine.length === 0) {
        setPeek(null);
        return;
      }
      if (game.phase === "deploy") {
        if (mine.length === 1 && !game.place(mine[0] as string, at)) say("Шикуйся в межах своєї зони", true);
        setView(game.view);
        scene.current?.sync(game.view, 0.6);
        return;
      }
      const engaged = mine.filter((id) => game.view.squads.find((s) => s.id === id)?.fighting);
      if (engaged.length > 0) give({ type: "disengage", squads: engaged, path: [at] });
      else give({ type: "move", squads: mine, path: [at] });
    },
    [game, map, rules, give, say, show],
  );

  const flyTo = useRef<(id: string) => void>(() => {});
  const handlers = useRef({ touchSquad, touchGround });
  handlers.current = { touchSquad, touchGround };

  /** The camera goes where the fight is, unless the player is leading it. */
  const followFight = useCallback(
    (now: FieldView, idle: number) => {
      const camera = scene.current?.camera;
      if (!camera || camera.idle <= idle || Date.now() < watched.current) return;
      const line = now.squads.filter((s) => s.side === side && s.status === "line");
      const fight = line.filter((s) => s.fighting);
      const near = fight.length > 0 ? fight : line;
      const heart = middleOf(near, 0);
      if (!heart) return;
      const foes = now.squads.filter((s) => s.side !== side && s.status === "line");
      const gap = (a: Squad, b: Squad) => Math.hypot(a.x - b.x, a.y - b.y);
      // Squads around a block have their middle inside a house: the eye goes to the squad closest to it. While
      // nobody fights yet it goes to whoever will meet the enemy first.
      const away = (s: Squad) =>
        fight.length > 0 || foes.length === 0
          ? Math.hypot(s.x / 100 - heart.x, s.y / 100 - heart.y)
          : Math.min(...foes.map((f) => gap(s, f)));
      const best = near.reduce((a, b) => (away(b) < away(a) ? b : a));
      // The enemy it stands against is in the picture too, when they are close.
      const foe = foes.reduce<Squad | null>((a, b) => (a && gap(best, a) <= gap(best, b) ? a : b), null);
      const lean = foe && gap(best, foe) < 9000 ? 0.5 : 0;
      const [x, y] = foe ? [best.x + (foe.x - best.x) * lean, best.y + (foe.y - best.y) * lean] : [best.x, best.y];
      camera.look(x / 100 - map.size / 200, y / 100 - map.size / 200);
    },
    [side, map],
  );

  /** Shows the missed ticks one after another, then the field as it is now. */
  const play = useCallback(() => {
    stopReplay.current?.();
    const shots = game.replay;
    if (shots.length < 2) return;
    const pace = Math.min(SHOT, REPLAY / shots.length);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      stopReplay.current = null;
      setReplaying(false);
      setView(game.view);
      scene.current?.sync(game.view, pace);
    };
    const show = (i: number) => {
      const shot = shots[i];
      if (!shot) return stop();
      setView(shot.view);
      scene.current?.sync(shot.view, i === 0 ? 0 : pace, shot.events);
      followFight(shot.view, 1.5);
      timer = setTimeout(() => show(i + 1), pace * 1000);
    };
    stopReplay.current = stop;
    setChosen([]);
    setPeek(null);
    setReplaying(true);
    show(0);
  }, [game, followFight]);

  // The scene lives as long as the battle.
  useEffect(() => {
    const [board, labels] = [canvas.current, layer.current];
    if (!board || !labels) return;
    let made: FieldScene;
    let gone = false;
    let frame = 0;
    try {
      made = new FieldScene({
        canvas: board,
        map: game.grid.map,
        grid: game.grid,
        troops,
        recipes: roster.recipes,
        skins: roster.skins,
        side,
        plain: weak(),
      });
    } catch {
      setFailed(true);
      return;
    }
    scene.current = made;
    if (import.meta.env.DEV) Object.assign(window, { battle: game });
    const marks = new Tags(
      labels,
      (id) => handlers.current.touchSquad(id),
      (id) => flyTo.current(id),
    );
    tags.current = marks;
    made.onTags = (list, far) => {
      marks.place(list);
      marks.point(game.phase === "over" ? null : far);
    };
    const fit = () => made.resize(board.clientWidth, board.clientHeight, window.devicePixelRatio);
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(board);

    const zone = game.grid.map.zones[side];
    const half = map.size / 200;
    const turn = Math.atan2(-Math.sin((zone.facing * Math.PI) / 8), Math.cos((zone.facing * Math.PI) / 8));
    // Back to a battle that goes on: straight to the squads, not to the place they started from.
    const first = game.replay[0]?.view ?? game.view;
    const line = first.phase === "deploy" ? [] : first.squads.filter((s) => s.side === side && s.status === "line");
    const start = middleOf(line.length > 0 ? line : [zone], half) as { x: number; y: number };
    made.camera.look(start.x, start.y, board.clientWidth < board.clientHeight ? 74 : 66, turn, true);
    made.zone = game.watching ? null : zone;

    let carried: string | null = null;
    made.camera.onDrag = (phase, tap) => {
      if (game.phase !== "deploy" || game.watching) return false;
      if (phase === "start") {
        carried = made.squadAt(tap, side);
        if (carried) setChosen([carried]);
        return carried !== null;
      }
      if (phase === "move" && carried && tap.ground) {
        const at = { x: Math.round((tap.ground.x + half) * 100), y: Math.round((tap.ground.z + half) * 100) };
        if (game.place(carried, at)) made.sync(game.view, 0.12);
      }
      if (phase === "end") {
        carried = null;
        setView(game.view);
      }
      return true;
    };
    made.camera.onTap = (tap) => {
      const id = made.squadAt(tap);
      if (id && !tap.other) handlers.current.touchSquad(id);
      else handlers.current.touchGround(tap);
    };

    let last = performance.now();
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { speed: chosenSpeed, paused: still, rush: hurry } = live.current;
      const pace = game.phase !== "fight" || !game.canHurry ? 1 : still ? 0 : hurry ? 9 : chosenSpeed;
      game.pace = pace;
      // While a lesson waits for the player only the hour stands still, not the men and the grass.
      if (game.phase === "fight" && pace > 0 && !live.current.hold) game.advance(dt * pace);
      made.frame(dt, pace);
    };

    made
      .prepare(first, (share, what) => {
        if (!gone) setProgress({ share, what });
      })
      .then(async () => {
        if (gone) return;
        made.sync(first, 0);
        // Behind the curtain: it takes a phone long.
        made.first();
        await new Promise((r) => requestAnimationFrame(r));
        if (gone) return;
        setProgress(null);
        // The first look at a battle goes from the enemy to the own line.
        const theirs = middleOf([game.grid.map.zones[otherSide(side)]], half);
        const flies = first.phase === "deploy" && theirs && !matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (flies) made.camera.fly({ x: theirs.x, z: theirs.y, far: 40, turn: turn + 0.7 }, 3.4);
        // Nobody has to choose a doctrine and places in the first battle of their life.
        // Nobody is there to say when: a lesson and a night begin by themselves.
        if (school || (game.watching && !game.online))
          setTimeout(() => !gone && game.phase === "deploy" && game.start(), flies ? 3300 : 300);
        play();
        last = performance.now();
        frame = requestAnimationFrame(loop);
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });

    return () => {
      gone = true;
      stopReplay.current?.();
      cancelAnimationFrame(frame);
      watcher.disconnect();
      marks.dispose();
      made.dispose();
      scene.current = null;
      tags.current = null;
    };
  }, [game, map, roster, troops, side, play, school]);

  // What the engine tells after every tick.
  useEffect(() => {
    const show = (now: FieldView, events: FieldEvent[], seconds: number) => {
      // The past is still being shown; it ends with whatever is true by then.
      if (stopReplay.current) return;
      scene.current?.sync(now, seconds, events);
      tags.current?.tell(events);
      setView(now);
      setMissed(game.missed);
      setAuto(game.auto);
      // The commander leads, the player only watches.
      if (game.auto) followFight(now, 6);
      else if (live.current.teaching) followFight(now, 3);
      const fresh = events.flatMap((e) => {
        const n = newsOf(e, now, side, rules.spells as Record<string, { name: string }>);
        return n ? [{ ...n, key: Math.random() }] : [];
      });
      // Sent after somebody who ran away before the blow: they stand and wait, and that has to be said.
      for (const s of now.squads) {
        const went = sent.current.get(s.id);
        const busy = s.fighting !== null || s.order.kind === "attack";
        if (went && !busy && s.side === side && s.status === "line" && s.order.kind === "none")
          fresh.push({
            text: `${s.name}: ціль утекла, чекають наказу`,
            tone: "plain",
            squad: s.id,
            key: Math.random(),
          });
        if (s.order.kind === "attack" && !s.fighting) sent.current.set(s.id, true);
        else sent.current.delete(s.id);
      }
      // What the fire has done is told once, when it goes out.
      for (const e of events) {
        if (e.type === "hit" && e.how === "fire" && now.squads.some((s) => s.id === e.to && s.side !== side))
          burned.current += e.kills;
      }
      if (burned.current > 0 && !now.zones.some((z) => z.kind === "fire-rain" && z.side === side)) {
        fresh.push({
          text: `У вогні полягло ${burned.current}`,
          tone: "good",
          squad: null,
          key: Math.random(),
        });
        burned.current = 0;
      }
      if (fresh.length > 0) setNews((old) => [...old, ...fresh].slice(-3));
      if (live.current.rush && (fresh.some((n) => n.tone === "bad") || now.phase === "over")) setRush(false);
      setChosen((ids) => {
        const alive = ids.filter((id) =>
          now.squads.some((s) => s.id === id && s.status !== "dead" && s.status !== "gone"),
        );
        return alive.length === ids.length ? ids : alive;
      });
    };
    game.onTick = show;
    game.onReplay = () => {
      setMissed(game.missed);
      play();
    };
    game.onChange = (now) => {
      if (stopReplay.current) return;
      setView(now);
      setAuto(game.auto);
    };
    game.onTrouble = setTrouble;
    game.open();
    return () => {
      game.close();
      game.onTick = null;
      game.onReplay = null;
      game.onChange = null;
      game.onTrouble = null;
    };
  }, [game, side, rules, followFight, play]);

  useEffect(() => {
    if (news.length === 0) return;
    const t = setTimeout(() => setNews((old) => old.slice(1)), 4200 / Math.max(1, speed));
    return () => clearTimeout(t);
  }, [news, speed]);

  useEffect(() => {
    game.auto = auto;
  }, [game, auto]);

  // Labels, frames and lines on the field follow the state.
  const hint: Hint | null = lesson?.touch ?? null;
  const pointed = hint && "squad" in hint ? hint.squad : null;
  const lessonId = lesson?.id;
  useEffect(() => {
    const made = scene.current;
    const marks = tags.current;
    if (!made || !marks || progress) return;
    made.chosen = new Set(chosen);
    marks.chosen = made.chosen;
    marks.guide = pointed;
    marks.sync(
      view.squads
        .filter((s) => s.status !== "dead" && s.status !== "gone")
        .map((s) => {
          const troop = troops[s.troop];
          return {
            squad: s,
            own: s.side === side,
            count: troop ? fightersOf(s, troop) : 0,
            icon: sprites.current?.querySelector(`[data-icon="${troop?.class}"]`)?.innerHTML ?? "",
            name: s.hero?.name ?? s.name,
            named: s.band !== undefined,
          };
        }),
      view,
    );
    made.zone = view.phase === "deploy" && !game.watching ? game.grid.map.zones[side] : null;
    const half = map.size / 200;
    const m = (p: { x: number; y: number }) => [p.x / 100 - half, p.y / 100 - half] as const;
    const lines: Way[] = [];
    made.aimed = peek;
    for (const id of chosen) {
      const s = view.squads.find((x) => x.id === id);
      if (!s) continue;
      const next = [...view.waiting]
        .reverse()
        .find((w) => w.order.type !== "cast" && w.order.squads.includes(id))?.order;
      const target =
        next?.type === "attack"
          ? next.target
          : next
            ? null
            : (s.fighting ?? (s.order.kind === "attack" ? s.order.target : s.shooting));
      const foe = target ? view.squads.find((x) => x.id === target) : undefined;
      const path =
        next?.type === "move" || next?.type === "disengage"
          ? next.path
          : s.order.kind === "move" || s.order.kind === "retreat"
            ? s.way.length > 0
              ? s.way
              : s.order.path
            : [];
      if (foe) lines.push({ points: [m(s), m(foe)], color: sideColors.foe, dashed: false, arrow: true });
      else if (path.length > 0 && !(next === undefined && s.order.kind === "none")) {
        lines.push({ points: [m(s), ...path.map(m)], color: sideColors.chosen, dashed: true, arrow: true });
      }
    }
    // Where the gift of the chosen hero works.
    const lead = view.squads.find((s) => s.id === chosen[0] && s.side === side && s.status === "line");
    const reach = giftOf(lead?.hero ?? null, rules)?.reach ?? 0;
    if (lead && reach > 0)
      lines.push({ points: circle(m(lead), reach / 100), color: giftColor, dashed: true, arrow: false });
    made.lines = lines;
  }, [view, chosen, peek, progress, troops, rules, side, map, game, pointed]);

  // The eye goes to whoever the lesson is about.
  useEffect(() => {
    const [body, eye] = [pointed && scene.current?.armies.bodies.get(pointed), scene.current?.camera];
    if (!body || !eye || !lessonId) return;
    eye.look(body.x, body.z, 58);
  }, [pointed, lessonId]);

  // The field is framed by what the panels at the bottom leave of the screen.
  const bottom = useRef<HTMLDivElement>(null);
  const teacher = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const speaks = lesson !== null;
  const loaded = progress === null;
  useEffect(() => {
    const box = bottom.current;
    if (!box || !loaded) return;
    const fit = () => {
      const eye = scene.current?.camera;
      if (!eye) return;
      const tall = window.innerHeight > window.innerWidth;
      eye.covered = tall ? box.offsetHeight : 0;
      const above = (speaks ? teacher.current : bar.current)?.getBoundingClientRect();
      eye.roof = tall ? (above?.bottom ?? 0) : 0;
      eye.aside = !tall && speaks && window.innerHeight < 560 ? (above?.right ?? 0) : 0;
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(box);
    if (teacher.current) watcher.observe(teacher.current);
    return () => watcher.disconnect();
  }, [loaded, speaks]);

  const getScene = useCallback(() => scene.current, []);
  const own = view.sides[side];
  const mine = view.squads.filter((s) => s.side === side);
  const picked = chosen.map((id) => view.squads.find((s) => s.id === id)).filter((s): s is Squad => s !== undefined);
  const first = picked[0];
  // While somebody teaches, only what the words are about: the fire, then everything at the end.
  const orders = !lesson || lesson.id === "alone" || (lesson.id === "spell" && first?.hero !== null);
  /** Leads the eye to a squad and to the closest enemy of it: an order needs both on the screen. */
  const fly = useCallback(
    (id: string, most?: number) => {
      const bodies = scene.current?.armies.bodies;
      const squad = game.view.squads.find((s) => s.id === id);
      const body = bodies?.get(id);
      if (!body || !squad) return;
      const near = game.view.squads
        .filter((s) => s.side !== squad.side && s.status === "line")
        .map((s) => ({ s, away: Math.hypot(s.x - squad.x, s.y - squad.y) / 100 }))
        .sort((a, b) => a.away - b.away)[0];
      scene.current?.camera.frame(body, (near && bodies?.get(near.s.id)) ?? null, most);
    },
    [game],
  );
  flyTo.current = fly;
  const total = rules.formats[view.format]?.maxTicks ?? 240;

  if (failed) {
    return (
      <div className="fb">
        <div className="fb-center fb-panel">
          <h2>Тут не виходить намалювати бій</h2>
          <p>Браузер не дав доступу до 3D-графіки. Спробуй інший браузер або увімкни апаратне прискорення.</p>
          <button type="button" className="fb-main" onClick={onLeave}>
            Назад
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fb fb-field" data-phase={view.phase} data-lesson={lesson?.id} data-aim={aim ?? undefined}>
      <canvas ref={canvas} className="fb-canvas" />
      <div className="fb-shade" />
      <div ref={layer} className="fb-tags" />
      <div ref={sprites} hidden>
        {troopClassIds.map((c) => (
          <span key={c} data-icon={c}>
            <Icon name={c} size={15} />
          </span>
        ))}
      </div>
      {progress ? (
        <Opening
          view={view}
          side={side}
          roster={roster}
          name={scenario.name}
          about={scenario.about}
          share={progress.share}
          doing={progress.what === "city" ? "Будуємо місто" : "Військо шикується"}
        />
      ) : (
        <>
          <Top
            box={bar}
            view={view}
            game={game}
            side={side}
            scenario={scenario}
            total={total}
            speed={speed}
            paused={paused}
            auto={auto}
            rush={rush}
            teaching={teaching}
            onLeave={onLeave}
            onSpeed={() => {
              setPaused(false);
              setSpeed((s) => speeds[(speeds.indexOf(s as 1) + 1) % speeds.length] as number);
            }}
            onPause={() => setPaused((p) => !p)}
            onAuto={() => setAuto((a) => !a)}
            onRush={() => {
              setPaused(false);
              setRush((r) => !r);
            }}
          />
          {lesson && (
            <Teacher
              box={teacher}
              name="Ярема Сивий"
              face={roster.portraits.kharakternyk}
              id={lesson.id}
              say={lesson.say}
              at={course.at}
              onSkip={() => setCourse({ at: lessons.length, since: null })}
            />
          )}
          <MiniMap map={game.grid.map} view={view} side={side} chosen={chosen} scene={getScene} />
          <div className="fb-news" aria-live="polite">
            {view.phase === "fight" && !teaching && <Brink view={view} side={side} rules={rules} />}
            {news.map((n) => (
              <button key={n.key} type="button" className={`fb-new ${n.tone}`} onClick={() => n.squad && fly(n.squad)}>
                {n.text}
              </button>
            ))}
          </div>
          {missed.length > 0 && view.phase !== "over" && !replaying && (
            <Missed lines={missed} view={view} side={side} roster={roster} onClose={() => setMissed([])} />
          )}
          {replaying && (
            <button type="button" className="fb-replay" onClick={() => stopReplay.current?.()}>
              <b>Поки тебе не було</b>
              <span>Пропустити</span>
            </button>
          )}
          <div className="fb-bottom" ref={bottom}>
            {trouble && (
              <div className="fb-toast bad" role="alert">
                {trouble}
              </div>
            )}
            {toast && (
              <div key={toast.key} className={`fb-toast ${toast.bad ? "bad" : ""}`} role="status">
                {toast.text}
              </div>
            )}
            {peek && (
              <Peek squad={view.squads.find((s) => s.id === peek)} roster={roster} onClose={() => setPeek(null)} />
            )}
            {view.phase === "deploy" && game.watching && (
              <div className="fb-panel fb-deploy">
                <p>
                  {view.structures.some((s) => s.kind === "fence" || s.kind === "gate")
                    ? "Ворог шикується під стінами. Залога чекає на них."
                    : "Стін іще нема, ворог піде просто до замку. Навіть один паркан затримає його під стрілами."}
                </p>
              </div>
            )}
            {view.phase === "deploy" && !game.watching && !school && (
              <Deploy
                doctrine={own.doctrine}
                hired={mine.some((s) => s.temporary)}
                onDoctrine={(d) => {
                  game.setDoctrine(d);
                  setView(game.view);
                }}
                onStart={() => {
                  setChosen([]);
                  game.start();
                  // Both armies on one screen: the first thing to see is where the enemy comes from.
                  const middle = mine[Math.floor(mine.length / 2)];
                  if (middle) fly(middle.id, 225);
                }}
              />
            )}
            {view.phase === "fight" && first && orders && (
              <Orders
                squads={picked}
                view={view}
                roster={roster}
                group={group}
                aim={aim}
                guide={hint && "spell" in hint ? hint.spell : null}
                onGroup={() => setGroup((g) => !g)}
                onAim={(s) => {
                  // A cry is for everybody around the hero: the first tap tells what it does, the second one calls.
                  if (aim === s && rules.spells[s]?.aim === "hero") give({ type: "cast", spell: s });
                  setAim((now) => (now === s ? null : s));
                }}
                onOrder={give}
                onClose={() => {
                  setChosen([]);
                  setAim(null);
                  setGroup(false);
                }}
              />
            )}
            {view.phase === "fight" && !game.watching && !auto && !school && !aim && (
              <Now
                view={view}
                side={side}
                context={roster.context}
                onTake={(chance) => {
                  if (!give(chance.order)) return;
                  setChosen([]);
                  show(chance.at);
                }}
              />
            )}
            {view.phase === "fight" && !game.watching && (
              <Points view={view} side={side} game={game} guide={hint !== null && "gems" in hint} />
            )}
            {view.phase !== "over" && (
              <div className="fb-cards">
                {mine.map((s) => (
                  <SquadCard
                    key={s.id}
                    squad={s}
                    gifted={mine.some((h) => h !== s && isGifted(h, s, troops[s.troop] as Troop, rules))}
                    roster={roster}
                    fight={view.phase === "fight" && !auto && !game.watching && !teaching}
                    chosen={chosen.includes(s.id)}
                    guide={pointed === s.id}
                    onTap={() => {
                      touchCard(s.id);
                      // A card of somebody out of sight also leads the eye there.
                      if (!aim && !chosen.includes(s.id) && !scene.current?.inSight(s.id)) fly(s.id);
                    }}
                    onHold={() => fly(s.id)}
                  />
                ))}
              </div>
            )}
          </div>
          {view.phase === "over" && (
            <Result
              view={view}
              side={side}
              tickSeconds={game.tickSeconds}
              spoils={game.result}
              roster={roster}
              onAgain={onAgain}
              next={next}
              onLeave={onLeave}
            />
          )}
        </>
      )}
    </div>
  );
}

/** The last warning: an army leaves the field when few squads stand, and the bars of strength do not show it. */
function Brink({ view, side, rules }: { view: FieldView; side: FieldSide; rules: Roster["context"]["rules"] }) {
  const lost = view.squads.some((s) => s.side === side && s.status !== "line");
  if (lost && leftToBreak(view, side, rules) === 1) {
    return <p className="fb-new bad brink">Ще один загін, і військо відступить!</p>;
  }
  const foe = otherSide(side);
  const broken = view.squads.some((s) => s.side === foe && s.status !== "line");
  return broken && leftToBreak(view, foe, rules) === 1 ? (
    <p className="fb-new good brink">Ворог от-от зламається</p>
  ) : null;
}

const ordersKey = "atlas.orders";
/** After so many orders nobody has to be told how to give one. */
const SEASONED = 12;
const ordersGiven = (): number => {
  try {
    return Number(localStorage.getItem(ordersKey) ?? 0);
  } catch {
    return 0;
  }
};
const seasoned = () => ordersGiven() >= SEASONED;
function learnOrder(): void {
  if (seasoned()) return;
  try {
    localStorage.setItem(ordersKey, String(ordersGiven() + 1));
  } catch {
    // A private window: the hint stays.
  }
}

/** So long the eye stays on a spell, a good moment waits for a finger, and the next one does not come. */
const WATCH_MS = 5_000;
const WAIT_MS = 7_000;
const REST_MS = 20_000;

/** "Now!": a good moment that one touch takes. It comes rarely and does not wait long. */
function Now(p: { view: FieldView; side: FieldSide; context: Roster["context"]; onTake: (chance: Chance) => void }) {
  const { view, side, context } = p;
  const came = useRef<{ key: string; at: number } | null>(null);
  const rests = useRef(Date.now() + WATCH_MS);
  const chance = useMemo(() => {
    const now = Date.now();
    const found = now < rests.current ? null : chanceOf(view, side, context);
    // Another moment while one is on the screen would jump from under the finger.
    if (came.current && (now - came.current.at > WAIT_MS || found?.key !== came.current.key)) {
      came.current = null;
      rests.current = now + REST_MS;
      return null;
    }
    if (found && !came.current) came.current = { key: found.key, at: now };
    return found;
  }, [view, side, context]);
  if (!chance) return null;
  return (
    <button
      type="button"
      className="fb-now"
      onClick={() => {
        rests.current = Date.now() + REST_MS;
        came.current = null;
        p.onTake(chance);
      }}
    >
      <b>Зараз!</b> {chance.text}
    </button>
  );
}

function Points(p: { view: FieldView; side: FieldSide; game: FieldGame; guide: boolean }) {
  const { view, side, game } = p;
  const { points, cap } = view.sides[side];
  const every = game.pointEvery;
  const wait = view.phase === "fight" && points < cap ? (every - (view.tick % every)) * game.tickSeconds : null;
  return (
    <div className={`fb-points ${p.guide ? "guide" : ""}`}>
      <div className="fb-gems" role="img" aria-label={`Наказів: ${points} з ${cap}`}>
        {Array.from({ length: cap }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: gems are a counter, their order is their identity
          <i key={i} className={i < points ? "full" : ""} />
        ))}
      </div>
      {wait !== null && <small>+1 за {time(wait)}</small>}
    </div>
  );
}

interface TopProps {
  box: RefObject<HTMLDivElement | null>;
  view: FieldView;
  game: FieldGame;
  side: FieldSide;
  scenario: FieldStage;
  total: number;
  speed: number;
  paused: boolean;
  auto: boolean;
  rush: boolean;
  /** Fewer things to press while there is a lesson. */
  teaching: boolean;
  onLeave: () => void;
  onSpeed: () => void;
  onPause: () => void;
  onAuto: () => void;
  onRush: () => void;
}

function Top({ box, view, game, side, scenario, total, speed, paused, auto, rush, teaching, ...on }: TopProps) {
  const [a, b] = [strengthLeft(view, side) / 10, strengthLeft(view, otherSide(side)) / 10];
  const foe = otherSide(side);
  return (
    <div ref={box} className="fb-top">
      <button type="button" className="fb-round fb-leave" onClick={on.onLeave} aria-label="Вийти з бою">
        <Icon name="back" />
      </button>
      <div className="fb-panel fb-score">
        <span>
          <b>{scenario[side].name}</b>
          <Strength side="own" left={a} />
        </span>
        <strong>
          {view.phase === "deploy" ? "стрій" : teaching ? "бій" : <Clock game={game} total={total} tick={view.tick} />}
        </strong>
        <span>
          <b>{scenario[foe].name}</b>
          <Strength side="foe" left={b} />
        </span>
      </div>
      {view.phase === "fight" && !game.watching && !teaching && (
        <button type="button" className={`fb-pill ${auto ? "on" : ""}`} onClick={on.onAuto} aria-pressed={auto}>
          Авто
        </button>
      )}
      <div className="fb-time">
        {view.phase === "fight" && game.canHurry && !teaching && (
          <>
            <button
              type="button"
              className={`fb-round ${paused ? "on" : ""}`}
              onClick={on.onPause}
              aria-label={paused ? "Далі" : "Пауза"}
            >
              <Icon name={paused ? "play" : "pause"} />
            </button>
            <button type="button" className="fb-round" onClick={on.onSpeed} aria-label="Швидкість">
              ×{speed}
            </button>
            <button
              type="button"
              className={`fb-round ${rush ? "on" : ""}`}
              onClick={on.onRush}
              aria-label="До важливої події"
            >
              <Icon name="skip" />
            </button>
          </>
        )}
        <SoundSwitch />
      </div>
    </div>
  );
}

/** Time left; in a battle by the clock of the server also the time till the next tick. */
function Clock({ game, total, tick }: { game: FieldGame; total: number; tick: number }) {
  const slow = game.online && game.tickSeconds > 10;
  const [, again] = useState(0);
  useEffect(() => {
    if (!slow) return;
    const t = setInterval(() => again((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [slow]);
  return <>{slow ? `тік за ${time(game.nextIn)}` : time((total - tick) * game.tickSeconds)}</>;
}

/** What happened while the phone was in the pocket: the latest first. */
function Missed(p: {
  lines: readonly LogLine[];
  view: FieldView;
  side: FieldSide;
  roster: Roster;
  onClose: () => void;
}) {
  const told = p.lines.flatMap(({ tick, event }, i) => {
    const news = newsOf(event, p.view, p.side, p.roster.context.rules.spells as Record<string, { name: string }>);
    return news ? [{ ...news, tick, key: i }] : [];
  });
  if (told.length === 0) return null;
  return (
    <button type="button" className="fb-panel fb-missed" onClick={p.onClose}>
      <b>Поки тебе не було</b>
      {told
        .slice(-6)
        .reverse()
        .map((n) => (
          <span key={n.key} className={n.tone}>
            {n.text}
          </span>
        ))}
      {told.length > 6 && <small>і ще {told.length - 6}</small>}
    </button>
  );
}

/** Before the battle: one button. How the squads behave on their own is for those who ask. */
function Deploy(p: {
  doctrine: StrategyId;
  /** Some of the squads are only hired. */
  hired: boolean;
  onDoctrine: (d: StrategyId) => void;
  onStart: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="fb-panel fb-deploy">
      {open && (
        <div className="fb-doctrines">
          {strategyIds
            .filter((d) => p.hired || d !== "protect-temporary")
            .map((d) => (
              <button key={d} type="button" className={d === p.doctrine ? "on" : ""} onClick={() => p.onDoctrine(d)}>
                {doctrines[d].name}
              </button>
            ))}
        </div>
      )}
      <div className="fb-deploy-row">
        <span>
          <small>{open ? doctrines[p.doctrine].about : "Загони можна перетягнути."}</small>
          <button type="button" className="fb-link" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? "Сховати" : "Тактика"}
          </button>
        </span>
        <button type="button" className="fb-main" onClick={p.onStart}>
          До бою
        </button>
      </div>
    </div>
  );
}

const aimHints = {
  place: "Торкнись місця на полі",
  "own-squad": "Торкнись свого загону",
  hero: "Торкнись знаку ще раз, щоб гукнути",
};

/** A ring on the ground, metres. */
const circle = ([x, z]: readonly [number, number], r: number): Way["points"] =>
  Array.from({ length: 49 }, (_, i) => {
    const a = (i * Math.PI) / 24;
    return [x + Math.cos(a) * r, z + Math.sin(a) * r] as const;
  });
const giftColor = "#e8c46a";

interface OrdersProps {
  squads: Squad[];
  view: FieldView;
  roster: Roster;
  group: boolean;
  aim: SpellId | null;
  /** The spell a lesson is about. */
  guide: SpellId | null;
  onGroup: () => void;
  onAim: (spell: SpellId) => void;
  onOrder: (order: FieldOrder) => boolean;
  onClose: () => void;
}

/** Whether the player keeps the further orders open: remembered from battle to battle. */
const moreOrders = {
  get: () => localStorage.getItem("atlas.orders") === "all",
  turn(on: boolean) {
    if (on) localStorage.setItem("atlas.orders", "all");
    else localStorage.removeItem("atlas.orders");
    return on;
  },
};

function Orders({ squads, view, roster, group, aim, guide, ...on }: OrdersProps) {
  const { rules, troops } = roster.context;
  const first = squads[0] as Squad;
  const ids = squads.map((s) => s.id);
  const many = squads.length > 1;
  const { costs } = rules.command;
  const own = view.sides[first.side];
  const target = first.fighting ?? first.shooting;
  const foe = target ? (view.squads.find((s) => s.id === target)?.name ?? null) : null;
  const fleeing = squads.every((s) => s.status === "fleeing");
  const shoots = squads.some((s) => troops[s.troop]?.attack === "ranged" || troops[s.troop]?.attack === "magic-area");
  const spells = first.hero ? (first.hero.spells ?? (Object.keys(rules.spells) as SpellId[])) : [];
  const lasts = aim ? (rules.spells[aim]?.ticks ?? 0) * formatOf(rules, view.format).tickSeconds : 0;
  const hint = aim
    ? aimHints[rules.spells[aim]?.aim ?? "place"]
    : fleeing
      ? "Поклич назад, поки герой поруч"
      : squads.some((s) => s.fighting)
        ? "Торкнись поля, щоб вийти з бою (−2)"
        : seasoned()
          ? null
          : "Торкнись поля: іти. Торкнись ворога: бити";
  // The common hint is for the first orders; later it only takes up the screen.
  const taught = own.spent > 4 && !aim && !fleeing;
  /** Touching the field and the enemy is enough for most battles; the rest opens for those who want it. */
  const [more, setMore] = useState(moreOrders.get);
  const open = more || group || many;
  const next: Stance[] = shoots ? ["attack", "defend", "hold-fire"] : ["attack", "defend"];
  return (
    <div className="fb-orders">
      {/* What comes and goes stands above the buttons: they never move from under a thumb. */}
      {!taught && <small className="fb-hint">{hint}</small>}
      <button type="button" className="ui-plate fb-orders-head" onClick={on.onClose} aria-label="Зняти вибір">
        <b>{many ? `Разом: ${squads.length} загони` : (first.hero?.name ?? first.name)}</b>
        <small>{many ? squads.map((s) => s.name).join(", ") : doing(first, foe)}</small>
        <Icon name="close" size={12} />
      </button>
      {first.hero && !many && aim && (
        <p className="fb-tells" role="status">
          <b>{rules.spells[aim]?.name}.</b> {rules.spells[aim]?.about.replace("{t}", span(lasts))}
        </p>
      )}
      {first.hero && !many && (
        <div className="fb-spells">
          <span className="fb-mana">
            <span className="ui-unseen">Мана </span>
            {own.mana}
          </span>
          {spells.map((id) => {
            const mana = spellCost(view, first.side, id, rules);
            const name = rules.spells[id]?.name ?? id;
            return (
              <button
                key={id}
                type="button"
                className={`fb-spell ${aim === id ? "on" : ""} ${guide === id ? "guide" : ""}`}
                disabled={own.mana < mana}
                onClick={() => on.onAim(id)}
                aria-label={`${name}, ${mana} мани`}
                title={name}
              >
                <Icon name={id} size={32} />
                <em>{mana}</em>
              </button>
            );
          })}
        </div>
      )}
      {!open && !fleeing && (
        <button type="button" className="fb-link" onClick={() => setMore(moreOrders.turn(true))}>
          Ще накази
        </button>
      )}
      <div className="fb-buttons" hidden={!open && !fleeing}>
        {fleeing ? (
          <Order
            icon="rally"
            name="Зібрати"
            cost={costs.rally}
            onTap={() => on.onOrder({ type: "rally", squads: ids })}
          />
        ) : (
          <>
            {squads.some((s) => s.moving) && (
              <Order
                icon="hold"
                name="Стій"
                cost={many ? costs.group : costs.hold}
                onTap={() => on.onOrder({ type: "hold", squads: ids })}
              />
            )}
            {next.map((s) => (
              <Order
                key={s}
                icon={stances[s].icon}
                name={stances[s].name}
                cost={many ? costs.group : costs.stance}
                on={squads.every((x) => x.stance === s)}
                onTap={() => on.onOrder({ type: "stance", squads: ids, stance: s })}
              />
            ))}
          </>
        )}
        <Order icon="group" name="Разом" on={group} onTap={on.onGroup} />
        {!fleeing && !group && <Order icon="close" name="Сховати" onTap={() => setMore(moreOrders.turn(false))} />}
      </div>
    </div>
  );
}

/** An order: a sign on a round iron plate, its price on the seal. */
function Order(p: { icon: string; name: string; cost?: number; on?: boolean; onTap: () => void }) {
  return (
    <button type="button" className={`fb-order ${p.on ? "on" : ""}`} onClick={p.onTap} aria-pressed={p.on}>
      <i>
        <Icon name={p.icon} size={27} />
      </i>
      <span>{p.name}</span>
      {p.cost !== undefined && <em>{p.cost}</em>}
    </button>
  );
}

function SquadCard(p: {
  squad: Squad;
  roster: Roster;
  /** The gift of a hero nearby works for this squad. */
  gifted: boolean;
  /** The battle goes on, and the player leads it. */
  fight: boolean;
  chosen: boolean;
  guide: boolean;
  onTap: () => void;
  onHold: () => void;
}) {
  const { squad, roster } = p;
  const troop = roster.troops[squad.troop];
  const picture = roster.portraits[squad.hero?.model ?? squad.troop] ?? roster.portraits[squad.troop];
  const lost = squad.status === "dead" || squad.status === "gone";
  /** Stands with nothing to do: with many squads one is easily forgotten. */
  const idle =
    p.fight &&
    squad.status === "line" &&
    squad.order.kind === "none" &&
    !squad.moving &&
    !squad.fighting &&
    !squad.shooting &&
    !squad.breaking;
  const count = lost || !troop ? 0 : fightersOf(squad, troop);
  const mood = lost
    ? "lost"
    : squad.status === "fleeing"
      ? "fleeing"
      : squad.morale < 3000
        ? "shaken"
        : squad.fighting
          ? "fighting"
          : "calm";
  return (
    <button
      type="button"
      className={`fb-card ${p.chosen ? "chosen" : ""} ${p.guide ? "guide" : ""}`}
      data-mood={mood}
      disabled={lost}
      onClick={p.onTap}
      onDoubleClick={p.onHold}
      aria-label={`${squad.hero?.name ?? squad.name}: ${count}`}
    >
      {picture ? <img src={picture} alt="" draggable={false} /> : <span className="fb-card-blank">{squad.name}</span>}
      {squad.band && <Scars of={squad.band} />}
      {squad.band && <Stripes rank={squad.band.rank} />}
      <span className={`fb-card-class ${p.gifted && !lost ? "gifted" : ""}`}>
        <Icon name={troop?.class ?? "infantry"} size={14} />
      </span>
      {squad.hero && (
        <span className="fb-card-hero">
          <Icon name="star" size={12} />
        </span>
      )}
      {idle && (
        <span className="fb-card-idle" title="Чекає наказу">
          <Icon name="condition" size={15} />
        </span>
      )}
      <span className="fb-card-foot">
        <b>{lost ? "—" : count}</b>
        <span className="fb-card-bars">
          <i className="hp" style={{ width: `${(100 * squad.hp) / squad.maxHp}%` }} />
          <i className="morale" style={{ width: `${squad.morale / 100}%` }} />
        </span>
      </span>
    </button>
  );
}

function Peek({ squad, roster, onClose }: { squad: Squad | undefined; roster: Roster; onClose: () => void }) {
  if (!squad) return null;
  const troop = roster.troops[squad.troop];
  if (!troop) return null;
  const picture = roster.portraits[squad.troop];
  return (
    <button type="button" className="fb-panel fb-peek" onClick={onClose}>
      {picture && <img src={picture} alt="" />}
      <span>
        <b>{squad.hero?.name ?? squad.name}</b>
        <small>
          {squad.band && `${troop.name}, ${veterans.ranks[squad.band.rank]?.name.toLowerCase()} · `}
          {fightersOf(squad, troop)} бійців · удар {troop.power} · захист {troop.defense} · дух{" "}
          {Math.round(squad.morale / 100)}
        </small>
        <small>
          {squad.band && squad.band.traits.length > 0
            ? squad.band.traits.map((t) => traitOf(t)?.name).join(" · ")
            : troop.lore}
        </small>
      </span>
    </button>
  );
}
