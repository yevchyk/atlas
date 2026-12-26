import {
  afterOrders,
  type FieldEvent,
  type FieldOrder,
  type FieldSide,
  type FieldStage,
  type FieldView,
  fightersOf,
  giftOf,
  isSiege,
  nightId,
  otherSide,
  type Squad,
  strategyIds,
  zealOf,
  zealReady,
} from "@atlas/battle/field";
import { type FieldMap, type SpellId, troopClassIds } from "@atlas/shared";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sound } from "../sound/player";
import { usePageStill } from "../ui/still";
import { aimWords, marksOf } from "./aim";
import { BoardHead } from "./BoardHead";
import { traitOf } from "./band";
import { Council, useCouncil } from "./Council";
import type { TapInfo } from "./camera";
import type { Chance } from "./chance";
import { Deploy } from "./Deploy";
import { famous, type Roster, veterans } from "./data";
import { type Act, actOf } from "./director";
import type { FieldGame, LogLine } from "./game";
import { Horn } from "./Horn";
import { Icon } from "./icons";
import { habit, leadSkill, orderSkill, spellSkill, zealSkill } from "./learned";
import { MiniMap } from "./MiniMap";
import type { Way } from "./marks";
import { Now } from "./Now";
import { Opening } from "./Opening";
import { Orders } from "./Orders";
import { type Gift, Result, type Way as WayOn } from "./Result";
import { Roads } from "./road";
import { SquadCard } from "./SquadCard";
import { scarce } from "./Strike";
import { beginning, follow, type Hint, lessonNow, lessons } from "./school/lessons";
import { Teacher } from "./school/Teacher";
import { Top } from "./Top";
import { Tags } from "./tags";
import { time } from "./time";
import { FieldScene, sideColors } from "./view";
import { leftToBreak } from "./why";
import { type News, newsOf, problems } from "./words";
import "./battle3d.css";
import "./board.css";

const speeds = [1, 2, 4] as const;
/** So long the eye stays on a spell, and longer while it still burns there; milliseconds. */
const WATCH_MS = 5_000;
const WATCH_MOST_MS = 12_000;
/** The eye goes back to the fight so long after the player has let the field go, and after they looked round; seconds. */
const TAPPED_S = 3;
const LOOKED_S = 12;
/** And so long after they have found a place with nobody in it. */
const EMPTY_S = 5;
/** So many times faster the hour goes while the armies only walk and nobody asks for anything. */
const WALK = 2;
/** So long it stays with those who have been sent on their own call; milliseconds. */
const SENT_MS = 8_000;
/** The last look at the field, before the count of the fallen, milliseconds. */
const FINALE_MS = 3_000;
/** The height of the row of orders on the board, pixels. */
const ROW = 58;
/** Which of several news is told. */
const weight: Record<News["tone"], number> = { bad: 2, good: 1, plain: 0 };
/** Haste: over an empty field, and while somebody fights, when it must still be possible to follow. */
const HASTE = { walk: 9, fight: 3 };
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
  /** From a finished battle straight to another one. */
  onward?: (won: boolean) => WayOn;
  /** The way to the map, where a battle leads on to something else. */
  onMap?: () => void;
  /** Asks for what a victory brings when the battle itself pays nothing. */
  onGift?: () => Promise<Gift>;
}

export function FieldBattle(props: Props) {
  const { map, scenario, roster, game, onLeave, onAgain, school = false } = props;
  const { castle } = scenario;
  /** The castle is what they fight for; beside one that only stands there it is a battle like any other. */
  const siege = isSiege(scenario);
  const night = scenario.id === nightId;
  /** A night is only looked at, from a moment before the first blow. */
  const tale = game.watching && !game.online;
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
  /** A squad calls and waits for a finger: the battle must not run away from it, and the eye goes to them. */
  const [caller, setCaller] = useState<string | null>(null);
  const call = useRef<Chance | null>(null);
  /** Whoever has been let go on their call is watched for a while. */
  const letGo = useRef<{ squad: string; until: number } | null>(null);
  const waits = caller !== null;
  const [toast, setToast] = useState<{ text: string; bad: boolean; key: number } | null>(null);
  const [news, setNews] = useState<(News & { key: number }) | null>(null);
  /** The squad of a hero shows how it stands instead of the spells. */
  const [tactics, setTactics] = useState(false);
  const [peek, setPeek] = useState<string | null>(null);
  const [missed, setMissed] = useState<readonly LogLine[]>(game.missed);
  const [trouble, setTrouble] = useState<string | null>(null);
  /** What was missed is being shown on the field; nothing can be ordered meanwhile. */
  const [replaying, setReplaying] = useState(false);
  const stopReplay = useRef<(() => void) | null>(null);
  /** The count stands over the field; a battle that ends before the player's eyes shows the winners first. */
  const [counted, setCounted] = useState(game.phase === "over");
  const over = view.phase === "over";
  useEffect(() => {
    if (!over || counted) return;
    const t = setTimeout(() => setCounted(true), FINALE_MS);
    return () => clearTimeout(t);
  }, [over, counted]);
  const { side } = game;
  const [gift, setGift] = useState<Gift | null>(null);
  const { onGift } = props;
  const triumph = over && view.winner === side;
  useEffect(() => {
    // Asked for while the winners still shout: it is on the plate when the count comes.
    if (triumph) onGift?.().then(setGift, () => undefined);
  }, [triumph, onGift]);

  /** How far the lesson has come; everything is learned from the start where there is none. */
  const [course, setCourse] = useState(school ? beginning : { at: lessons.length, since: null });
  const [given, setGiven] = useState<readonly FieldOrder[]>([]);
  /** Somebody in a fight has been lit by a word already, whether anybody has taught it or not. */
  const [lit, setLit] = useState(false);
  const teaching = course.at < lessons.length && view.phase !== "over";
  const { context } = roster;
  const lesson = teaching ? lessonNow(course, { view, side, context, chosen, aim, given, lit }) : null;
  useEffect(() => {
    if (teaching) setCourse((now) => follow(now, { view, side, context, chosen, aim, given, lit }));
  }, [teaching, view, side, context, chosen, aim, given, lit]);

  // Things the frame loop and the finger handlers read: always the latest, never a reason to redraw.
  const live = useRef({
    chosen,
    group,
    aim,
    speed,
    paused,
    rush,
    teaching,
    waits,
    hold: false,
    walks: false,
    blood: false,
    asked: false,
  });
  live.current = {
    ...{ chosen, group, aim, speed, paused, rush, teaching, waits },
    ...{ walks: live.current.walks, asked: live.current.asked },
    blood: view.squads.some((s) => s.fighting || s.shooting || s.breaking),
    hold: lesson?.hold ?? false,
  };

  const say = useCallback((text: string, bad = false) => setToast({ text, bad, key: Math.random() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const give = useCallback(
    (order: FieldOrder): boolean => {
      // Said to those who are at it already, an attack is the word that lights them.
      const lights =
        order.type === "attack" &&
        game.view.squads.some(
          (s) => order.squads.includes(s.id) && (s.fighting || s.shooting) && zealReady(game.view, s),
        );
      const problem = game.order(order);
      if (problem) {
        say(problems[problem], true);
        sound.shake([15, 50, 15]);
        return false;
      }
      sound.play("order");
      orderSkill.learn();
      if (order.type === "cast") spellSkill.learn();
      // They have looked round for this order: now the fight is worth seeing again, after a spell once it has fallen.
      scene.current?.camera.release();
      if (lights) {
        zealSkill.learn();
        setLit(true);
      }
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
      setTactics(false);
      const { group: joint, chosen: now } = live.current;
      if (!joint) setChosen(now.length === 1 && now[0] === id ? [] : [id]);
      else if (now.includes(id)) {
        setChosen(now.filter((x) => x !== id));
        if (now.length === 1) setGroup(false);
      } else if (now.length < rules.command.groupMax) setChosen([...now, id]);
      else say(`Разом ходить не більше ${rules.command.groupMax} загонів`, true);
    },
    [rules, say],
  );

  /** Until when the eye stays where a spell has fallen, and until when at most. */
  const watched = useRef(0);
  const watchedMost = useRef(0);
  /** Own squads on their way to a blow. */
  const sent = useRef(new Map<string, true>());
  /** Enemies fallen in the fire that still burns. */
  const burned = useRef<number | null>(null);
  /** Whether the armies have met. */
  const met = useRef(false);

  /** A spell is worth seeing: the eye sees where it falls and does not lose those who fight beside it. */
  const show = useCallback(
    (at: { x: number; y: number }, wide: number) => {
      watched.current = Date.now() + WATCH_MS;
      watchedMost.current = Date.now() + WATCH_MOST_MS;
      const made = scene.current;
      if (!made) return;
      const [x, z, r] = [at.x / 100 - map.size / 200, at.y / 100 - map.size / 200, wide / 100];
      const place = [
        { x: x - r, z },
        { x: x + r, z },
        { x, z: z - r },
        { x, z: z + r },
      ];
      const own = game.view.squads
        .filter((s) => s.side === side && s.status === "line")
        .sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))
        .flatMap((s) => made.armies.bodies.get(s.id) ?? []);
      made.camera.witness(place, own);
    },
    [game, map, side],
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
        } else {
          // At those who walk it is aimed a little ahead.
          const lead = marksOf(game.view, side, roster.context, spell).find((m) => m.squad === id);
          const at = lead?.at ?? { x: squad.x, y: squad.y };
          if (!give({ type: "cast", spell, at })) return;
          setAim(null);
          show(at, rule?.size ?? 0);
        }
        return;
      }
      if (game.watching) setPeek((now) => (now === id ? null : id));
      else if (squad.side === side) select(id);
      else if (mine.length > 0 && game.phase === "fight") give({ type: "attack", squads: mine, target: id });
      else setPeek((now) => (now === id ? null : id));
    },
    [game, side, rules, roster, give, select, show],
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
          show(at, rule?.size ?? 0);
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

  /** Shows both armies, or the own one and the field before it when the enemy is too far. */
  const overlook = useCallback(
    (now: FieldView) => {
      const half = map.size / 200;
      const stand = (own: boolean) =>
        now.squads
          .filter((s) => (s.side === side) === own && s.status === "line")
          .map((s) => ({ x: s.x / 100 - half, z: s.y / 100 - half }));
      scene.current?.camera.overlook(stand(true), stand(false));
    },
    [side, map],
  );

  /** The act the eye is with. */
  const act = useRef<Act | null>(null);
  /** The camera goes where the fight is, unless the player has moved it `looked` seconds ago or less. */
  const followFight = useCallback(
    (now: FieldView, looked: number) => {
      const made = scene.current;
      if (!made) return;
      const rest = now.squads.some((s) => s.status === "line" && made.inSight(s.id)) ? looked : EMPTY_S;
      if (made.camera.idle <= Math.min(TAPPED_S, looked) || made.camera.left <= Math.min(rest, looked)) return;
      if (Date.now() < watched.current) return;
      // Where the men are drawn, not where the engine has them: in a fight the front rows step forward.
      const half = map.size / 200;
      const spot = (s: { x: number; y: number }) => ({ x: s.x / 100 - half, z: s.y / 100 - half });
      const look = (at: readonly { x: number; y: number }[]) => {
        const [lead] = at;
        const away = (s: Squad) => (lead ? Math.hypot(s.x - lead.x, s.y - lead.y) : 0);
        const others = now.squads.filter((s) => s.side === side && s.status === "line" && !at.includes(s));
        made.camera.follow(at.map(spot), others.sort((a, b) => away(a) - away(b)).map(spot));
      };
      const { current: asks } = call;
      if (asks) {
        const by = asks.kind === "fire" ? undefined : now.squads.find((s) => s.id === asks.by);
        act.current = null;
        return look(by ? [by, asks.at] : [asks.at]);
      }
      // The captain asks what to do: the whole field is the question, both armies if the screen holds them.
      const { asked, chosen: hand } = live.current;
      if (asked && hand.length === 0) {
        act.current = null;
        return overlook(now);
      }
      const { current: gone } = letGo;
      const sentOn = gone && Date.now() < gone.until ? [gone.squad] : null;
      // A squad in the hand that has no enemy yet waits for a finger: the field must not slide from under it.
      const waits = now.squads.filter((s) => hand.includes(s.id));
      const busy = waits.some((s) => s.fighting || s.shooting || s.order.kind === "attack");
      if (!sentOn && !busy && waits.some((s) => made.inSight(s.id))) return;
      const next = actOf(now, side, new Set(sentOn ?? hand), act.current);
      if (!next) return;
      act.current = next;
      look(next.squads);
    },
    [side, map, overlook],
  );

  /** The last look: at those who did the most of what decided the battle. */
  const bow = useCallback((now: FieldView) => {
    const [best] = now.squads
      .filter((s) => s.side === now.winner && s.status === "line")
      .sort((a, b) => b.kills - a.kills);
    const body = best && scene.current?.armies.bodies.get(best.id);
    if (body) scene.current?.camera.glide(body.to.x, body.to.z, 46);
  }, []);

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
        night,
        castle,
      });
    } catch {
      setFailed(true);
      return;
    }
    scene.current = made;
    if (import.meta.env.DEV) Object.assign(window, { battle: game, field: made });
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
      const points = live.current.chosen.length > 0 && !live.current.group && game.phase === "fight";
      const id =
        made.squadAt(tap, undefined, points ? otherSide(side) : undefined) ??
        // The flag has just been there: whoever aims at an enemy does not mean the grass behind them.
        (points ? marks.was(tap.x, tap.y) : null);
      if (id && !tap.other) handlers.current.touchSquad(id);
      else handlers.current.touchGround(tap);
    };

    let last = performance.now();
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { speed: chosenSpeed, paused: still, rush: hurry, waits: slow, walks, blood } = live.current;
      const usual = walks ? Math.max(WALK, chosenSpeed) : chosenSpeed;
      const haste = blood ? Math.max(HASTE.fight, chosenSpeed) : HASTE.walk;
      const pace = game.phase !== "fight" || !game.canHurry ? 1 : still ? 0 : slow ? 1 : hurry ? haste : usual;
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
        // The first look at a battle goes from the enemy to the own line; in a friendly one from the neighbour's hall.
        const hall = castle?.aside && castle;
        const horde = tale ? first.squads.filter((s) => s.side !== side && s.status === "line") : [];
        const theirs = middleOf(
          hall ? [hall] : horde.length > 0 ? horde : [game.grid.map.zones[otherSide(side)]],
          half,
        );
        const flies =
          (tale || first.phase === "deploy") && theirs && !matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (tale) setNews({ text: "Глупа ніч. Дозорець сурмить", tone: "bad", squad: null, key: Math.random() });
        if (flies) made.camera.fly({ x: theirs.x, z: theirs.y, far: hall ? 60 : 40, turn: turn + 0.7 }, 3.4);
        // Nobody has to choose a doctrine and places in the first battle of their life.
        if (school) setTimeout(() => !gone && game.phase === "deploy" && game.start(), flies ? 3300 : 300);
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
  }, [game, map, roster, troops, side, play, school, night, tale, castle]);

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
      // Fire is looked at as long as it burns somebody. An empty one is no reason to miss the blows of the own squads.
      if (Date.now() < watched.current) {
        const burning = now.zones.filter((z) => z.kind === "fire-rain" && z.side === side);
        const caught = burning.some((z) =>
          now.squads.some(
            (s) => s.side !== side && s.status === "line" && Math.hypot(s.x - z.at.x, s.y - z.at.y) < z.size,
          ),
        );
        const lost = now.squads.filter((s) => s.side === side && s.fighting);
        if (caught) watched.current = Math.min(watchedMost.current, Date.now() + 2_500);
        else if (lost.length > 0 && !lost.some((s) => scene.current?.inSight(s.id))) watched.current = 0;
      }
      // Whoever leads looks where they want; the eye goes back to the fight once they have left it alone.
      if (now.phase === "fight" && !live.current.paused && !live.current.aim)
        followFight(
          now,
          game.auto ||
            live.current.teaching ||
            call.current ||
            live.current.asked ||
            // The last blow is what everybody has fought for.
            leftToBreak(now, otherSide(side), rules) === 1
            ? TAPPED_S
            : LOOKED_S,
        );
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
          burned.current = (burned.current ?? 0) + e.kills;
      }
      if (burned.current !== null && !now.zones.some((z) => z.kind === "fire-rain" && z.side === side)) {
        fresh.push({
          // A few giants are not a crowd: the player hears why nobody fell.
          text: burned.current > 0 ? `У вогні полягло ${burned.current}` : "Вогонь лише обпік їх: він для юрби",
          tone: burned.current > 0 ? "good" : "plain",
          squad: null,
          key: Math.random(),
        });
        burned.current = null;
      }
      // One word at a time: what goes wrong first.
      const [said] = fresh.sort((a, b) => weight[b.tone] - weight[a.tone]);
      if (said) setNews(said);
      const first = !met.current && now.squads.some((s) => s.fighting || s.shooting);
      if (first) met.current = true;
      if (live.current.rush && (first || fresh.some((n) => n.tone === "bad") || now.phase === "over")) setRush(false);
      if (now.phase === "over") {
        // The field is looked at now, not led: no frames and arrows over it.
        setChosen([]);
        setAim(null);
        setPeek(null);
        bow(now);
      }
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
  }, [game, side, rules, followFight, play, bow]);

  useEffect(() => {
    if (!news) return;
    const t = setTimeout(() => setNews(null), 3600 / Math.max(1, speed));
    return () => clearTimeout(t);
  }, [news, speed]);

  useEffect(() => {
    game.auto = auto;
  }, [game, auto]);

  /** What has just been said is seen at once, also while the battle stands still. */
  const told = useMemo(() => afterOrders(view, rules), [view, rules]);
  const roads = useMemo(() => new Roads(game.grid), [game]);
  /** Where the spell in the hand could fall, the best place first. */
  const targets = useMemo(
    () => (aim ? marksOf(view, side, roster.context, aim) : []),
    [aim, view, side, roster.context],
  );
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
    marks.guide = pointed ?? caller;
    marks.aims = aimWords(targets);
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
    made.leads = null;
    for (const id of chosen) {
      const s = told.squads.find((x) => x.id === id);
      if (!s) continue;
      // Where it was told to go comes before whom it still holds off.
      const path =
        s.order.kind === "move" || s.order.kind === "retreat" ? (s.way.length > 0 ? s.way : s.order.path) : [];
      const target = path.length > 0 ? null : s.order.kind === "attack" ? s.order.target : (s.fighting ?? s.shooting);
      const foe = target ? view.squads.find((x) => x.id === target) : undefined;
      if (chosen.length === 1) made.leads = { squad: id, foe: foe?.id ?? null };
      // Whoever walks goes around the houses, and so does the line; those who fly and shoot need no road.
      const walks = !troops[s.troop]?.traits.includes("flies");
      if (foe) {
        const road = walks && s.fighting !== foe.id && s.shooting !== foe.id ? roads.to(s, foe) : [];
        lines.push({ points: [s, ...road, foe].map(m), color: sideColors.foe, dashed: false, arrow: true });
      } else if (path[0]) {
        const road = walks && s.way.length === 0 ? roads.to(s, path[0]) : [];
        lines.push({ points: [s, ...road, ...path].map(m), color: sideColors.chosen, dashed: true, arrow: true });
      }
    }
    // Where the gift of the chosen hero works.
    const lead = view.squads.find((s) => s.id === chosen[0] && s.side === side && s.status === "line");
    const reach = giftOf(lead?.hero ?? null, rules)?.reach ?? 0;
    if (lead && reach > 0)
      lines.push({ points: circle(m(lead), reach / 100), color: giftColor, dashed: true, arrow: false });
    // How far the hand of the hero reaches, and how wide the spell falls on the best place.
    const rule = aim ? rules.spells[aim] : undefined;
    if (lead && rule?.aim === "place")
      lines.push({ points: circle(m(lead), rules.mana.reach / 100), color: giftColor, dashed: true, arrow: false });
    const [best] = targets;
    if (rule && best)
      lines.push({ points: circle(m(best.at), rule.size / 100), color: fireColor, dashed: false, arrow: false });
    made.lines = lines;
  }, [view, told, chosen, peek, progress, troops, rules, side, map, game, pointed, caller, aim, targets, roads]);

  /** The battle goes on and it is the player who leads. */
  const leads = view.phase === "fight" && !game.watching && !auto;
  const council = useCouncil(view, side, roster.context, leads && !school && !siege);
  live.current.asked = council.say !== null;
  live.current.walks =
    (leads || tale) &&
    !school &&
    !council.say &&
    chosen.length === 0 &&
    !aim &&
    !view.squads.some((s) => s.fighting || s.shooting);
  // How the squads behave until they are told is chosen once; a storm of walls has its own ways.
  const lines = view.phase === "deploy" && progress === null && !school && !game.watching && !siege;
  useEffect(() => {
    const usual = strategyIds.find((id) => id === habit.get());
    if (!lines || !usual || usual === game.view.sides[side].doctrine) return;
    game.setDoctrine(usual);
    setView(game.view);
  }, [lines, game, side]);

  // The field is framed by what the panels leave of the screen.
  const board = useRef<HTMLElement>(null);
  const teacher = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const speaks = lesson !== null || council.say !== null;
  const loaded = progress === null;
  useEffect(() => {
    const box = board.current;
    if (!box || !loaded) return;
    const fit = () => {
      const eye = scene.current?.camera;
      if (!eye) return;
      const tall = window.innerHeight > window.innerWidth;
      // The row of orders comes and goes; the field must not jump with it.
      const row = tall && !box.querySelector(".fb-acts") ? ROW : 0;
      eye.board = box.offsetHeight;
      eye.covered = box.offsetHeight + row;
      const words = speaks ? teacher.current?.getBoundingClientRect() : undefined;
      eye.roof = (tall && words?.bottom) || (bar.current?.getBoundingClientRect().bottom ?? 0);
      eye.aside = !tall && window.innerHeight < 560 ? (words?.right ?? 0) : 0;
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(box);
    if (teacher.current) watcher.observe(teacher.current);
    return () => watcher.disconnect();
  }, [loaded, speaks]);

  // The captain's card takes a part of the screen: the armies move to what is left of it.
  const asks = council.say !== null;
  useEffect(() => {
    const eye = scene.current?.camera;
    if (loaded && asks && eye && eye.left > TAPPED_S) overlook(game.view);
  }, [loaded, asks, game, overlook]);

  // The first look before a battle ends with the whole line on the screen, not with the middle of an empty zone.
  useEffect(() => {
    const made = scene.current;
    if (!loaded || !made || (game.view.phase !== "deploy" && !tale)) return;
    const line = game.view.squads.filter((s) => s.side === side).flatMap((s) => made.armies.bodies.get(s.id) ?? []);
    if (line.length > 0) made.camera.gather(line);
  }, [loaded, game, side, tale]);

  const getScene = useCallback(() => scene.current, []);
  const own = view.sides[side];
  const mine = told.squads.filter((s) => s.side === side);
  const picked = chosen.map((id) => told.squads.find((s) => s.id === id)).filter((s): s is Squad => s !== undefined);
  const first = picked[0];
  // While somebody teaches, only what the words are about: the fire, then everything at the end.
  const orders =
    !lesson ||
    ["charge", "zeal", "heart", "alone"].includes(lesson.id) ||
    (lesson.id === "spell" && first?.hero !== null);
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
  /** Shows whom a lesson sends together with whom it sends them at; the eye stays while the finger goes from one to the other. */
  const pair = useCallback(
    (id: string) => {
      const [bodies, line] = [scene.current?.armies.bodies, game.view.squads.filter((s) => s.status === "line")];
      const squad = line.find((s) => s.id === id);
      if (!bodies || !squad) return;
      const near = (to: Squad, own: boolean) =>
        line
          .filter((s) => (s.side === side) === own)
          .sort((a, b) => Math.hypot(a.x - to.x, a.y - to.y) - Math.hypot(b.x - to.x, b.y - to.y))[0];
      const led = line.find((s) => s.side === side && live.current.chosen.includes(s.id));
      const [own, foe] = squad.side === side ? [squad, near(squad, false)] : [led ?? near(squad, true), squad];
      const at = (s: Squad | undefined) => (s ? (bodies.get(s.id) ?? []) : []);
      const both = scene.current?.camera.overlook([at(own)].flat(), [at(foe)].flat());
      // Too far apart for one picture: whoever has to be touched is the one to see.
      if (!both && squad.side !== side) fly(squad.id, 235);
    },
    [game, side, fly],
  );
  // Nobody aims at what cannot be seen: the eye goes to the best place for a spell as soon as there is one, and
  // again when all of them have walked out of sight and no finger leads the eye.
  const harms = aim !== null && rules.spells[aim]?.aim === "place" && (rules.spells[aim]?.power ?? 0) > 0;
  const sought = useRef<SpellId | null>(null);
  const hero = first?.id;
  useEffect(() => {
    const [best] = targets;
    const made = scene.current;
    if (!aim || !best || !made) {
      if (!aim) sought.current = null;
      return;
    }
    const again = sought.current === aim;
    if (again && (made.camera.idle <= TAPPED_S || targets.some((t) => made.inSight(t.squad)))) return;
    sought.current = aim;
    const [from, to] = [hero && made.armies.bodies.get(hero), made.armies.bodies.get(best.squad)];
    if (from && to && !made.inSight(best.squad)) made.camera.frame(to, from);
  }, [aim, targets, hero]);
  // The eye goes to whoever the lesson is about, and to whom they face: the words are about both. Not before the
  // spell of the last lesson has been seen.
  useEffect(() => {
    if (!pointed || !lessonId) return;
    const t = setTimeout(() => pair(pointed), Math.max(0, watched.current - Date.now()));
    return () => clearTimeout(t);
  }, [pointed, lessonId, pair]);
  const total = rules.formats[view.format]?.maxTicks ?? 240;
  // Six faces in a row are still faces; a bigger army stands in two.
  const rows = Math.ceil(mine.length / (mine.length > 12 ? 8 : 6));
  const columns = Math.ceil(mine.length / Math.max(1, rows));
  /** In a fight: strong blows still in a squad, or it only waits for a word. Flames on whoever walks say nothing. */
  const zealSign = (s: Squad): "lit" | "ready" | null => {
    if (view.phase !== "fight" || s.status !== "line" || !(s.fighting || s.shooting)) return null;
    if (zealOf(told, s).blows > 0) return "lit";
    return leads && own.points > 0 && zealReady(told, s) ? "ready" : null;
  };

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
    <div
      className="fb fb-field"
      data-phase={view.phase}
      data-lesson={lesson?.id}
      data-aim={aim ?? undefined}
      data-scarce={scarce(own, game.tickSeconds) || undefined}
    >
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
          foes={scenario[side === "attacker" ? "defender" : "attacker"].name}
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
              out="Я вже вмію"
              onOut={() => setCourse({ at: lessons.length, since: null })}
            />
          )}
          {council.say && !paused && (
            <Council box={teacher} view={view} side={side} roster={roster} say={council.say} onClose={council.close} />
          )}
          <MiniMap map={game.grid.map} view={view} side={side} chosen={chosen} scene={getScene} />
          <div className="fb-news" aria-live="polite">
            {paused && view.phase === "fight" && (
              <p className="fb-new">{game.watching ? "Час стоїть" : "Час стоїть, накази діють"}</p>
            )}
            {view.phase === "fight" && !teaching && !paused && <Brink view={view} side={side} rules={rules} />}
            {news && (
              <button
                key={news.key}
                type="button"
                className={`fb-new ${news.tone}`}
                onClick={() => news.squad && fly(news.squad)}
              >
                {news.text}
              </button>
            )}
          </div>
          {missed.length > 0 && view.phase !== "over" && !replaying && (
            <Missed lines={missed} view={view} side={side} roster={roster} onClose={() => setMissed([])} />
          )}
          <div className="fb-bottom">
            {replaying && (
              <button type="button" className="fb-replay" onClick={() => stopReplay.current?.()}>
                <b>Поки тебе не було</b>
                <span>Пропустити</span>
              </button>
            )}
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
              <p className="fb-panel fb-watch">
                {view.structures.some((s) => s.kind === "fence" || s.kind === "gate")
                  ? "Ворог шикується під стінами. Залога чекає на них."
                  : "Стін іще нема, ворог піде просто до замку. Навіть один паркан затримає його під стрілами."}
              </p>
            )}
            {leads && !school && !aim && !council.say && (
              <Now
                view={view}
                side={side}
                roster={roster}
                onCall={(chance) => {
                  call.current = chance;
                  setCaller(chance?.by ?? null);
                  if (chance) setRush(false);
                }}
                onTake={(chance) => {
                  if (!give(chance.order)) return;
                  setChosen([]);
                  if (chance.order.type === "cast") show(chance.at, rules.spells[chance.order.spell]?.size ?? 0);
                  else letGo.current = { squad: chance.by, until: Date.now() + SENT_MS };
                }}
                onLate={() => say("Уже пізно")}
                seen={(id) => scene.current?.inSight(id) ?? true}
              />
            )}
            {!over && (
              <section className="fb-board" ref={board}>
                <BoardHead
                  view={told}
                  side={side}
                  game={game}
                  roster={roster}
                  name={scenario[side].name}
                  squads={picked}
                  group={group}
                  aim={aim}
                  far={harms && targets.length === 0}
                  auto={auto}
                  tactics={tactics}
                  plain={school}
                  onTactics={() => setTactics((t) => !t)}
                  onHero={(id) => {
                    setTactics(false);
                    if (!chosen.includes(id)) touchCard(id);
                  }}
                  onDrop={() => setAim(null)}
                />
                {view.phase === "deploy" && !game.watching && !school && (
                  <Deploy
                    doctrine={own.doctrine}
                    plain={!siege && !leadSkill.known()}
                    hired={mine.some((s) => s.temporary)}
                    onDoctrine={(d) => {
                      habit.set(d);
                      game.setDoctrine(d);
                      setView(game.view);
                    }}
                    onStart={() => {
                      setChosen([]);
                      game.start();
                      // The own line and the field before it; the enemy too when they stand near enough.
                      overlook(game.view);
                    }}
                  />
                )}
                {leads && !first && !teaching && (
                  <Horn squads={mine} cost={rules.command.costs.group} guide={council.say !== null} onOrder={give} />
                )}
                {leads && first && orders && (
                  <Orders
                    squads={picked}
                    view={told}
                    roster={roster}
                    group={group}
                    aim={aim}
                    tactics={tactics}
                    guide={hint && "spell" in hint ? hint.spell : hint && "strike" in hint ? "strike" : null}
                    plain={school}
                    onGroup={() => setGroup((g) => !g)}
                    onAim={(s) => {
                      // A cry is for everybody around the hero: the first tap tells what it does, the second one calls.
                      if (aim === s && rules.spells[s]?.aim === "hero") give({ type: "cast", spell: s });
                      setAim((now) => (now === s ? null : s));
                    }}
                    onOrder={give}
                  />
                )}
                <div className="fb-cards" data-rows={rows} style={{ "--columns": columns } as CSSProperties}>
                  {mine.map((s) => (
                    <SquadCard
                      key={s.id}
                      squad={s}
                      roster={roster}
                      fight={leads && !teaching}
                      zeal={zealSign(s)}
                      chosen={chosen.includes(s.id)}
                      guide={pointed === s.id || caller === s.id}
                      onTap={() => {
                        // A card of somebody out of sight leads the eye there; only a squad that is seen is let go.
                        const far = !aim && !scene.current?.inSight(s.id);
                        if (far) fly(s.id);
                        if (!far || group || !chosen.includes(s.id)) touchCard(s.id);
                      }}
                      onHold={() => fly(s.id)}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
          {over && !counted && (
            <button type="button" className="fb-finale" onClick={() => setCounted(true)}>
              <b className={`ui-cast ${view.winner === otherSide(side) ? "steel" : ""}`}>
                {view.winner === side ? "Перемога" : view.winner === "draw" ? "Нічия" : "Поразка"}
              </b>
            </button>
          )}
          {over && counted && (
            <Result
              view={view}
              side={side}
              tickSeconds={game.tickSeconds}
              spoils={game.result}
              gift={gift}
              watching={game.watching}
              roster={roster}
              place={
                famous(map)
                  ? {
                      name: `${map.name}, ${map.city}`,
                      credit: map.credit,
                      photo: (w, h) => scene.current?.photo(w, h) ?? null,
                    }
                  : undefined
              }
              on={
                props.onward?.(view.winner === side) ??
                (onAgain ? { text: "Ще раз", go: onAgain } : { text: props.next ?? "До битв", go: onLeave })
              }
              aside={
                props.onMap
                  ? { sign: "nav-map", text: "На мапу", go: props.onMap }
                  : onAgain && { sign: "nav-battles", text: "До битв", go: onLeave }
              }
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

/** A ring on the ground, metres. */
const circle = ([x, z]: readonly [number, number], r: number): Way["points"] =>
  Array.from({ length: 49 }, (_, i) => {
    const a = (i * Math.PI) / 24;
    return [x + Math.cos(a) * r, z + Math.sin(a) * r] as const;
  });
const giftColor = "#e8c46a";
const fireColor = "#ff8a3a";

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
