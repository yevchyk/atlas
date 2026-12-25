import {
  type FieldContext,
  type FieldOrder,
  type FieldSide,
  type FieldView,
  fightersOf,
  inLine,
  orderProblem,
  type Squad,
  zealReady,
} from "@atlas/battle/field";

/** A good moment on the field: what one touch would do right now. */
export interface Chance {
  key: string;
  text: string;
  order: FieldOrder;
  at: { x: number; y: number };
}

/** Fewer than this in the circle is a waste of mana. */
const WORTH = 30;
/** Riders reach the side of a squad from here before it turns, centimetres. */
const RIDE = 11_000;
const RIDERS = new Set(["cavalry", "swarm"]);

const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Moments a new player would miss, the best first: enemies crowded where fire can fall without touching friends,
 * an enemy busy with one squad while riders stand free, a squad in a fight that only waits for a word. They only
 * point; the rules of the battle decide what is allowed.
 * @param more `soft` lets a moment that is already shown stay while it is still good; `zeal` teaches the word
 */
export function chancesOf(
  view: FieldView,
  side: FieldSide,
  context: FieldContext,
  more: { soft?: boolean; zeal?: boolean } = {},
): Chance[] {
  const line = view.squads.filter(inLine);
  const [own, foes] = [line.filter((s) => s.side === side), line.filter((s) => s.side !== side)];
  const men = (s: Squad) => {
    const troop = context.troops[s.troop];
    return troop ? fightersOf(s, troop) : 0;
  };
  const found: Chance[] = [];
  const add = (key: string, text: string, order: FieldOrder, at: { x: number; y: number }) => {
    if (orderProblem(view, side, order, context) === null) found.push({ key, text, order, at });
  };

  const fire = context.rules.spells["fire-rain"];
  if (fire) {
    // Around whoever falls into the middle of the circle, with a step to spare for friends who move.
    const spare = more.soft ? 600 : 1_500;
    const crowds = foes
      .filter((f) => (more.soft || !f.moving) && own.every((s) => gap(s, f) > fire.size + spare))
      .map((f) => ({ f, under: foes.filter((x) => gap(x, f) < fire.size * 0.7).reduce((sum, x) => sum + men(x), 0) }))
      .filter((c) => c.under >= (more.soft ? WORTH / 2 : WORTH))
      .sort((a, b) => b.under - a.under);
    for (const { f, under } of crowds)
      add(
        `fire-${f.id}`,
        `${fire.name} накриє ${under}`,
        { type: "cast", spell: "fire-rain", at: { x: f.x, y: f.y } },
        f,
      );
  }

  for (const foe of foes) {
    if (!foe.fighting) continue;
    const riders = own
      .filter((s) => RIDERS.has(context.troops[s.troop]?.class ?? "") && !s.fighting && !s.chasing)
      .filter((s) => gap(s, foe) < RIDE)
      .sort((a, b) => gap(a, foe) - gap(b, foe));
    for (const rider of riders)
      add(
        `ride-${rider.id}-${foe.id}`,
        `${rider.name}: удар збоку`,
        { type: "attack", squads: [rider.id], target: foe.id },
        foe,
      );
  }

  if (more.zeal) {
    const waiting = own
      .filter((s) => s.fighting && zealReady(view, s))
      .sort((a, b) => b.hp - a.hp || (a.id < b.id ? -1 : 1));
    for (const s of waiting)
      if (s.fighting)
        add(`zeal-${s.id}`, `${s.name}: навались!`, { type: "attack", squads: [s.id], target: s.fighting }, s);
  }
  return found;
}

/** The best of them. */
export const chanceOf = (view: FieldView, side: FieldSide, context: FieldContext): Chance | null =>
  chancesOf(view, side, context)[0] ?? null;
