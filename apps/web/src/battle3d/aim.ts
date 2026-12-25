import { type FieldContext, type FieldSide, type FieldView, fightersOf, inLine, type Squad } from "@atlas/battle/field";
import type { SpellId } from "@atlas/shared";

type Place = { x: number; y: number };

const gap = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
/** A squad is caught whole when its middle lies this deep in the circle: its edges stand farther out. */
const DEEP = 0.7;

/** Whom a harmful circle would catch if it fell there: enemies who surely burn, and friends who might. */
export function caughtAt(
  view: Pick<FieldView, "squads">,
  side: FieldSide,
  context: FieldContext,
  at: Place,
  size: number,
): { foes: number; own: number } {
  const men = (of: Squad[]) =>
    of.reduce((sum, s) => {
      const troop = context.troops[s.troop];
      return troop ? sum + fightersOf(s, troop) : sum;
    }, 0);
  const line = view.squads.filter(inLine);
  return {
    foes: men(line.filter((s) => s.side !== side && gap(s, at) < size * DEEP)),
    own: men(line.filter((s) => s.side === side && gap(s, at) < size)),
  };
}

export interface Mark {
  /** The enemy in the middle of the circle. */
  squad: string;
  at: Place;
  foes: number;
  own: number;
}

/**
 * Where a harmful spell could fall right now: on every enemy the casters reach, the best place first. Friends in
 * the fire spoil a place more than anything else. Empty for spells that do no harm.
 */
export function marksOf(view: FieldView, side: FieldSide, context: FieldContext, spell: SpellId): Mark[] {
  const rule = context.rules.spells[spell];
  if (!rule || rule.aim !== "place" || rule.power === 0) return [];
  const line = view.squads.filter(inLine);
  const casters = line.filter((s) => s.side === side && s.hero && (s.hero.spells?.includes(spell) ?? true));
  return line
    .filter((s) => s.side !== side && casters.some((c) => gap(c, s) <= context.rules.mana.reach))
    .map((s) => ({ squad: s.id, at: { x: s.x, y: s.y }, ...caughtAt(view, side, context, s, rule.size) }))
    .sort((a, b) => Number(a.own > 0) - Number(b.own > 0) || b.foes - a.foes || (a.squad < b.squad ? -1 : 1));
}
