import {
  type FieldContext,
  type FieldOrder,
  type FieldSide,
  type FieldView,
  inLine,
  orderProblem,
  type Squad,
  said,
  sideOfBlow,
  skillMoment,
  skillOf,
  zealReady,
} from "@atlas/battle/field";
import { isSoft, shootsAfar, type Troop } from "@atlas/shared";
import { marksOf, soon } from "./aim";

export type CallKind = "rally" | "save" | "fire" | "ride" | "hunt" | "press" | "skill" | "zeal";

/** A good moment on the field: what one touch would do right now, and who asks for it. */
export interface Chance {
  key: string;
  kind: CallKind;
  /** The squad that calls: its face is on the plate, and its name. */
  by: string;
  who: string;
  text: string;
  order: FieldOrder;
  at: { x: number; y: number };
}

/** Fewer than this in the circle is a waste of mana. */
const WORTH = 30;
/** Riders reach the side of a squad from here before it turns, those on foot from nearer; centimetres. */
const RIDE = 11_000;
const RUN = 5_500;
/** Shooters with nobody of their own this near are easy prey. */
const GUARD = 3_000;
/** Whoever has so little spirit left runs after one more good blow, hundredths. */
const SHAKY = 4_500;
const RIDERS = new Set(["cavalry", "swarm", "flyer"]);

const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const order = (a: Squad, b: Squad) => (a.id < b.id ? -1 : 1);

/**
 * Moments a player could miss, the most pressing first: friends who run past the hero, shooters caught hand to hand,
 * enemies crowded where fire can fall without touching friends, a busy or unguarded enemy near somebody with free
 * hands, one whose spirit is about to break, a squad in a fight that only waits for a word. They only point; the
 * rules of the battle decide what is allowed.
 * @param more `soft` lets a moment that is already shown stay while it is still good; `zeal` teaches the word;
 * `alone` is for a player who finds the places for fire without help; `seen` tells who is on the screen: for a word
 * the eye does not leave the fight it is with
 */
export function chancesOf(
  view: FieldView,
  side: FieldSide,
  context: FieldContext,
  more: { soft?: boolean; zeal?: boolean; alone?: boolean; seen?: (id: string) => boolean } = {},
): Chance[] {
  const line = view.squads.filter(inLine);
  const [own, foes] = [line.filter((s) => s.side === side), line.filter((s) => s.side !== side)];
  const found: Chance[] = [];
  const add = (by: Squad, about: string, chance: Pick<Chance, "kind" | "text" | "order" | "at">) => {
    if (orderProblem(view, side, chance.order, context) !== null) return;
    const [key, who] = [`${chance.kind}-${by.id}-${about}`, by.hero?.name ?? by.name];
    found.push({ key, by: by.id, who, ...chance });
  };
  const classOf = (s: Squad) => context.troops[s.troop]?.class ?? "";
  const is = (s: Squad, what: (troop: Troop) => boolean) => {
    const troop = context.troops[s.troop];
    return troop !== undefined && what(troop);
  };
  /** Those who are not made for a hand-to-hand fight. */
  const soft = (s: Squad) => is(s, (t) => shootsAfar(t) || isSoft(t));
  const strike = (kind: CallKind, by: Squad, foe: Squad, text: string) =>
    add(by, foe.id, { kind, text, order: { type: "attack", squads: [by.id], target: foe.id }, at: foe });

  const runaways = view.squads
    .filter((s) => s.side === side && s.status === "fleeing" && s.hp * 4 >= s.maxHp)
    .sort((a, b) => b.hp - a.hp || order(a, b));
  for (const s of runaways)
    add(s, "", { kind: "rally", text: "Утеча! Спинити", order: { type: "rally", squads: [s.id] }, at: s });

  /** Those who can be sent somewhere without spoiling what they do. */
  const free = own.filter((s) => !s.fighting && !soft(s) && s.order.kind !== "move" && s.order.kind !== "retreat");
  for (const friend of own.filter((s) => soft(s) && s.fighting)) {
    const foe = foes.find((f) => f.id === friend.fighting);
    if (!foe) continue;
    const [near] = free
      .filter((s) => s.chasing !== foe.id && gap(s, foe) < (RIDERS.has(classOf(s)) ? RIDE : RUN))
      .sort((a, b) => gap(a, foe) - gap(b, foe) || order(a, b));
    if (near) strike("save", near, foe, "До стрільців, на поміч!");
  }

  const fire = more.alone ? undefined : context.rules.spells["fire-rain"];
  const hero = own.find((s) => s.hero);
  if (fire && hero) {
    // With a step to spare for friends who move.
    const spare = more.soft ? 600 : 1_500;
    const clear = (at: { x: number; y: number }) =>
      own.every((s) => gap(s, at) > fire.size + spare && gap(soon(s, view, 2, context), at) > fire.size + spare);
    for (const { squad, at, foes: under, fall } of marksOf(view, side, context, "fire-rain"))
      if (under >= (more.soft ? WORTH / 2 : WORTH) && fall > 0 && clear(at))
        add(hero, squad, {
          kind: "fire",
          text: `${fire.name} спалить до ${fall}`,
          order: { type: "cast", spell: "fire-rain", at },
          at,
        });
  }

  // One touch away from the side of somebody who looks the other way: riders from afar, others from close by.
  const hands = free.filter((s) => !s.chasing);
  const nearest = (from: Squad, all: readonly Squad[], reach: number) =>
    all.filter((f) => gap(from, f) < reach).sort((a, b) => gap(from, a) - gap(from, b) || order(a, b))[0];
  const reachOf = (s: Squad) => (RIDERS.has(classOf(s)) ? RIDE : RUN);
  for (const s of [...hands].sort((a, b) => reachOf(b) - reachOf(a) || order(a, b))) {
    const foe = nearest(
      s,
      foes.filter((f) => f.fighting && f.fighting !== s.id),
      reachOf(s),
    );
    if (foe) strike("ride", s, foe, sideOfBlow(foe, s) === "rear" ? "Удар у спину!" : "Удар збоку!");
  }
  for (const s of hands.filter((h) => RIDERS.has(classOf(h)))) {
    const prey = foes.filter((f) => soft(f) && foes.every((o) => o === f || soft(o) || gap(o, f) > GUARD));
    const foe = nearest(s, prey, RIDE);
    if (foe) strike("hunt", s, foe, "На стрільців!");
  }

  const ready = own.filter((s) => s.fighting && zealReady(view, s)).sort((a, b) => b.hp - a.hp || order(a, b));
  for (const s of ready) {
    const foe = foes.find((f) => f.id === s.fighting);
    if (foe && foe.morale < SHAKY) strike("press", s, foe, "Ще удар, і ворог побіжить!");
  }
  // What a squad can do once in a while, when its moment has come.
  for (const s of own.filter((o) => more.soft || (more.seen?.(o.id) ?? true)).sort(order)) {
    const skill = skillOf(context.troops[s.troop], context.rules);
    if (skill && !said(view, s.id) && skillMoment(view, s, skill, context))
      add(s, "", { kind: "skill", text: skill.name, order: { type: "skill", squads: [s.id] }, at: s });
  }
  if (more.zeal)
    for (const s of ready.filter((r) => more.soft || (more.seen?.(r.id) ?? true))) {
      const foe = foes.find((f) => f.id === s.fighting);
      if (foe) strike("zeal", s, foe, "Навались!");
    }
  return found;
}

/** The best of them. */
export const chanceOf = (view: FieldView, side: FieldSide, context: FieldContext): Chance | null =>
  chancesOf(view, side, context)[0] ?? null;
