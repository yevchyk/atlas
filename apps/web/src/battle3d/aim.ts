import {
  ahead,
  type FieldContext,
  type FieldSide,
  type FieldView,
  fightersOf,
  inLine,
  type Squad,
} from "@atlas/battle/field";
import type { SpellId } from "@atlas/shared";

type Place = { x: number; y: number };

const gap = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
/** A squad is caught whole when its middle lies this deep in the circle: its edges stand farther out. */
const DEEP = 0.7;

/**
 * Where a squad will be after so many ticks if it goes on as it goes now. Who stands or fights stays, and nobody
 * walks through an enemy.
 */
export function soon(s: Squad, view: Pick<FieldView, "squads">, ticks: number, { rules, troops }: FieldContext): Place {
  const at = { x: s.x, y: s.y };
  if (!s.moving || s.fighting) return at;
  const pace = rules.move.base + ((troops[s.troop]?.speed ?? 0) + (s.band?.drill.speed ?? 0)) * 100;
  const met = view.squads
    .filter((o) => o.side !== s.side && inLine(o))
    .reduce((least, o) => Math.min(least, gap(o, s) - rules.body.contact), Number.POSITIVE_INFINITY);
  return ahead(at, s.dir, Math.round(Math.max(0, Math.min(pace * ticks, met))));
}

/**
 * Whom a harmful circle would catch if it fell there: enemies who will burn for most of its time, not only for the
 * first moment, and friends who might.
 */
export function caughtAt(
  view: Pick<FieldView, "squads">,
  side: FieldSide,
  context: FieldContext,
  at: Place,
  size: number,
  ticks = 1,
): { foes: number; own: number } {
  const men = (of: Squad[]) =>
    of.reduce((sum, s) => {
      const troop = context.troops[s.troop];
      return troop ? sum + fightersOf(s, troop) : sum;
    }, 0);
  const line = view.squads.filter(inLine);
  const times = Array.from({ length: ticks }, (_, i) => i);
  const burns = (s: Squad, reach: number) =>
    times.filter((t) => gap(soon(s, view, t, context), at) < reach).length * 2 > ticks;
  return {
    foes: men(line.filter((s) => s.side !== side && burns(s, size * DEEP))),
    own: men(line.filter((s) => s.side === side && times.some((t) => gap(soon(s, view, t, context), at) < size))),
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
 * Where a harmful spell could fall right now: on every enemy the casters reach, the best place first. Whoever walks
 * is led a little, so that the fire burns where they are going. Friends in the fire spoil a place more than anything
 * else. Empty for spells that do no harm.
 */
export function marksOf(view: FieldView, side: FieldSide, context: FieldContext, spell: SpellId): Mark[] {
  const rule = context.rules.spells[spell];
  if (rule?.aim !== "place" || rule.power === 0) return [];
  const line = view.squads.filter(inLine);
  const casters = line.filter((s) => s.side === side && s.hero && (s.hero.spells?.includes(spell) ?? true));
  return line
    .filter((s) => s.side !== side)
    .map((s) => ({ squad: s.id, at: soon(s, view, (rule.ticks - 1) / 2, context) }))
    .filter(({ at }) => casters.some((c) => gap(c, at) <= context.rules.mana.reach))
    .map((m) => ({ ...m, ...caughtAt(view, side, context, m.at, rule.size, rule.ticks) }))
    .sort((a, b) => Number(a.own > 0) - Number(b.own > 0) || b.foes - a.foes || (a.squad < b.squad ? -1 : 1));
}
