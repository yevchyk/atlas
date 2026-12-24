import {
  type FieldContext,
  type FieldOrder,
  type FieldSide,
  type FieldView,
  fightersOf,
  inLine,
  orderProblem,
  type Squad,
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
 * Looks for a moment a new player would miss: enemies crowded where fire can fall without touching friends, or an
 * enemy busy with one squad while riders stand free. It only points; the rules of the battle decide what is allowed.
 */
export function chanceOf(view: FieldView, side: FieldSide, context: FieldContext): Chance | null {
  const line = view.squads.filter(inLine);
  const [own, foes] = [line.filter((s) => s.side === side), line.filter((s) => s.side !== side)];
  const men = (s: Squad) => {
    const troop = context.troops[s.troop];
    return troop ? fightersOf(s, troop) : 0;
  };
  const allowed = (order: FieldOrder) => orderProblem(view, side, order, context) === null;

  const fire = context.rules.spells["fire-rain"];
  if (fire) {
    // Around whoever falls into the middle of the circle, with a step to spare for friends who move.
    const best = foes
      .filter((f) => !f.moving && own.every((s) => gap(s, f) > fire.size + 1_500))
      .map((f) => ({ f, under: foes.filter((x) => gap(x, f) < fire.size * 0.7).reduce((sum, x) => sum + men(x), 0) }))
      .filter((c) => c.under >= WORTH)
      .sort((a, b) => b.under - a.under)[0];
    const order: FieldOrder | null = best
      ? { type: "cast", spell: "fire-rain", at: { x: best.f.x, y: best.f.y } }
      : null;
    if (best && order && allowed(order))
      return { key: `fire-${best.f.id}`, text: `${fire.name} накриє ${best.under}`, order, at: best.f };
  }

  for (const foe of foes) {
    if (!foe.fighting) continue;
    const rider = own
      .filter((s) => RIDERS.has(context.troops[s.troop]?.class ?? "") && !s.fighting && !s.chasing)
      .filter((s) => gap(s, foe) < RIDE)
      .sort((a, b) => gap(a, foe) - gap(b, foe))[0];
    if (!rider) continue;
    const order: FieldOrder = { type: "attack", squads: [rider.id], target: foe.id };
    if (allowed(order)) return { key: `ride-${rider.id}-${foe.id}`, text: `${rider.name}: удар збоку`, order, at: foe };
  }
  return null;
}
