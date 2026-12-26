import {
  type FieldContext,
  type FieldOrder,
  type FieldSide,
  type FieldView,
  fightersOf,
  type Squad,
  zealReady,
} from "@atlas/battle/field";
import type { SpellId } from "@atlas/shared";

/** What the pupil has in front of them. */
export interface Desk {
  view: FieldView;
  side: FieldSide;
  context: FieldContext;
  chosen: readonly string[];
  aim: SpellId | null;
  /** Orders the game has taken since the battle began. */
  given: readonly FieldOrder[];
  /** The pupil has already sent somebody at an enemy they were at: that is the word the last lesson is about. */
  lit?: boolean;
}

/** What to touch next: it glows. */
export type Hint = { squad: string } | { spell: SpellId } | { strike: true };

interface Lesson {
  id: string;
  say: string;
  /** The battle goes on until then, without a word. */
  when?: (d: Desk) => boolean;
  /** Nothing to learn here any more: the squad has fled, the mana is gone. */
  pointless?: (d: Desk) => boolean;
  /** The hour stands still until the pupil has done it; otherwise the words stay for so many ticks. */
  until?: (d: Desk) => boolean;
  ticks?: number;
  touch?: (d: Desk) => Hint | null;
}

const inLine = (s: Squad) => s.status === "line";
const own = (d: Desk) => d.view.squads.filter((s) => s.side === d.side && inLine(s));
const foes = (d: Desk) => d.view.squads.filter((s) => s.side !== d.side && inLine(s));
const far = (a: Squad, b: Squad) => Math.hypot(a.x - b.x, a.y - b.y);
const leader = (d: Desk) => own(d).find((s) => s.hero);
const byTroop = (d: Desk, troop: string) => own(d).find((s) => s.troop === troop && !s.hero);

/** The enemy closest to a squad. */
function front(d: Desk, to: Squad | undefined): Squad | undefined {
  return to && [...foes(d)].sort((a, b) => far(a, to) - far(b, to))[0];
}

/** Fire hurts every one of a crowd; two giants in it only get warm, and the pupil sees nothing happen. */
const CROWD = 8;

/** A crowd the leader can reach with the fire and no friend stands next to: fire burns everybody. */
export function lonely(d: Desk): Squad | undefined {
  const hero = leader(d);
  if (!hero) return undefined;
  const { rules, troops } = d.context;
  const burns = (rules.spells["fire-rain"]?.size ?? 2000) + 1200;
  const men = (s: Squad) => {
    const troop = troops[s.troop];
    return troop ? fightersOf(s, troop) : 0;
  };
  // Both sides keep moving, so the very edge is no place to aim at.
  const near = foes(d).filter((f) => far(hero, f) < rules.mana.reach * 0.92 && men(f) >= CROWD);
  const safe = near.filter((f) => own(d).every((s) => far(s, f) > burns));
  // The largest crowd burns best.
  return safe.sort((a, b) => men(b) - men(a))[0];
}

const attacks = (d: Desk, squad: Squad | undefined) =>
  squad !== undefined && d.given.some((o) => o.type === "attack" && o.squads.includes(squad.id));

/** First the squad, then the enemy. */
const send = (d: Desk, squad: Squad | undefined): Hint | null => {
  if (!squad) return null;
  if (!d.chosen.includes(squad.id)) return { squad: squad.id };
  const foe = front(d, squad);
  return foe ? { squad: foe.id } : null;
};

const fire: SpellId = "fire-rain";

/** The strongest squad in a fight that would answer a word now. */
const eager = (d: Desk): Squad | undefined =>
  own(d)
    .filter((s) => s.fighting && zealReady(d.view, s))
    .sort((a, b) => b.hp - a.hp || (a.id < b.id ? -1 : 1))[0];
/** Somebody strikes with zeal while the word is being taught. */
const answered = (d: Desk) => own(d).some((s) => s.fighting && (s.zeal?.blows ?? 0) > 0);

const onTheWay = (d: Desk) => d.view.waiting.some((w) => w.order.type === "attack");

/** One thing after another, each of them once. The captain says it himself. */
export const lessons: readonly Lesson[] = [
  {
    id: "choose",
    say: "Я Ярема, а то моя сотня. Торкнись козаків: я йду з ними.",
    pointless: (d) => !leader(d),
    until: (d) => d.chosen.includes(leader(d)?.id ?? "") || attacks(d, leader(d)),
    touch: (d) => ({ squad: leader(d)?.id ?? "" }),
  },
  {
    id: "attack",
    say: "Бачиш нечисть? Торкнись її, і ми вдаримо.",
    pointless: (d) => !leader(d) || foes(d).length === 0,
    until: (d) => attacks(d, leader(d)),
    touch: (d) => send(d, leader(d)),
  },
  {
    id: "shoot",
    say: "Тепер так само стрільців. Стрілятимуть самі, щойно дістануть.",
    pointless: (d) => !byTroop(d, "strilets"),
    until: (d) => attacks(d, byTroop(d, "strilets")),
    touch: (d) => send(d, byTroop(d, "strilets")),
  },
  {
    id: "spell",
    // On a long street the armies walk for a while before anybody can be reached.
    when: (d) => lonely(d) !== undefined || !leader(d) || own(d).some((s) => s.fighting),
    say: "Поки йдемо, підпалимо їх. Обери мене, торкни вогонь, тоді ворога.",
    pointless: (d) => !leader(d) || !lonely(d) || d.view.sides[d.side].mana < (d.context.rules.spells[fire]?.mana ?? 0),
    until: (d) => d.given.some((o) => o.type === "cast"),
    touch: (d) => {
      const [hero, foe] = [leader(d), lonely(d)];
      if (!hero || !foe) return null;
      if (d.aim === fire) return { squad: foe.id };
      return d.chosen.includes(hero.id) ? { spell: fire } : { squad: hero.id };
    },
  },
  {
    id: "charge",
    when: (d) => own(d).some((s) => s.fighting),
    say: "Зчепились! Вершники ламають стрій з розгону. Обери їх і кинь туди ж.",
    pointless: (d) => !byTroop(d, "vershnyk") || foes(d).length === 0,
    until: (d) => attacks(d, byTroop(d, "vershnyk")),
    touch: (d) => send(d, byTroop(d, "vershnyk")),
  },
  {
    id: "heart",
    say: "Бачиш смужку під числом? То дух. Щойно впаде, вони побіжать.",
    ticks: 4,
    touch: (d) => {
      const weak = [...foes(d)].sort((a, b) => a.morale - b.morale)[0];
      return weak ? { squad: weak.id } : null;
    },
  },
  {
    id: "zeal",
    // Those who were sent have spent their first strong blows and got their breath back. An order that is still on
    // its way is the last lesson, not this one.
    when: (d) => eager(d) !== undefined && !answered(d) && !onTheWay(d),
    say: "Важко йде! Обери загін у бою й гукни: навались! Удар стане сильнішим.",
    pointless: (d) => d.lit === true || !leader(d) || foes(d).length === 0,
    until: (d) => answered(d) || onTheWay(d),
    touch: (d) => {
      const squad = eager(d);
      if (!squad) return null;
      return d.chosen.includes(squad.id) ? { strike: true } : { squad: squad.id };
    },
  },
  { id: "alone", say: "Далі твоя черга. Дотисни їх!", ticks: 3 },
];

export interface Course {
  /** Place in the list; its length when all is learned. */
  at: number;
  /** Tick the current words were said at; null while nothing is said. */
  since: number | null;
}
export const beginning: Course = { at: 0, since: null };

/** Where the pupil is now. The same course when nothing has changed. */
export function follow(course: Course, desk: Desk): Course {
  let { at, since } = course;
  const { tick, phase } = desk.view;
  if (phase === "deploy") return course;
  if (phase === "over") at = lessons.length;
  for (let lesson = lessons[at]; lesson; lesson = lessons[at]) {
    if (since === null && lesson.when && !lesson.when(desk)) break;
    since ??= tick;
    const learned = lesson.until ? lesson.until(desk) : tick - since >= (lesson.ticks ?? 0);
    if (!learned && !lesson.pointless?.(desk)) break;
    at += 1;
    since = null;
  }
  return at === course.at && since === course.since ? course : { at, since };
}

/** What is said now, what glows, and whether the hour stands still. */
export function lessonNow(
  course: Course,
  desk: Desk,
): { id: string; say: string; touch: Hint | null; hold: boolean } | null {
  const lesson = lessons[course.at];
  if (!lesson || course.since === null) return null;
  // Out of points nothing can be ordered: the hour must go on until some come back.
  const able = desk.view.sides[desk.side].points > 0;
  return {
    id: lesson.id,
    say: lesson.say,
    touch: lesson.touch?.(desk) ?? null,
    hold: lesson.until !== undefined && able,
  };
}
