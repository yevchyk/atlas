import {
  ahead,
  type FieldContext,
  type FieldSide,
  type FieldView,
  fightersOf,
  inLine,
  type Squad,
  scorch,
} from "@atlas/battle/field";
import type { SpellId, Troop } from "@atlas/shared";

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

/** How many of a squad fall if it stays in the fire for so many ticks. */
function burnt(s: Squad, troop: Troop, power: number, ticks: number): number {
  let { hp } = s;
  for (let i = 0; i < ticks && hp > 0; i++) hp = Math.max(0, hp - scorch({ ...s, hp }, troop, power));
  return fightersOf(s, troop) - fightersOf({ ...s, hp }, troop);
}

/**
 * Whom a harmful circle would catch if it fell there: enemies who will burn for most of its time, not only for the
 * first moment, how many of them at most will fall, and friends who might be caught.
 */
export function caughtAt(
  view: Pick<FieldView, "squads">,
  side: FieldSide,
  context: FieldContext,
  at: Place,
  { size, power, ticks }: { size: number; power: number; ticks: number },
): { foes: number; fall: number; own: number } {
  const men = (of: Squad[]) =>
    of.reduce((sum, s) => {
      const troop = context.troops[s.troop];
      return troop ? sum + fightersOf(s, troop) : sum;
    }, 0);
  const line = view.squads.filter(inLine);
  const times = Array.from({ length: ticks }, (_, i) => i);
  const inside = (s: Squad, reach: number) => times.filter((t) => gap(soon(s, view, t, context), at) < reach).length;
  const foes = line.filter((s) => s.side !== side);
  return {
    foes: men(foes.filter((s) => inside(s, size * DEEP) * 2 > ticks)),
    fall: foes.reduce((sum, s) => {
      const troop = context.troops[s.troop];
      return troop ? sum + burnt(s, troop, power, inside(s, size)) : sum;
    }, 0),
    own: men(line.filter((s) => s.side === side && inside(s, size) > 0)),
  };
}

export interface Mark {
  /** The enemy in the middle of the circle. */
  squad: string;
  at: Place;
  /** How many of them stand in the circle, and how many of those fall if nobody runs out of it. */
  foes: number;
  fall: number;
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
    .map((m) => ({ ...m, ...caughtAt(view, side, context, m.at, rule) }))
    .sort(
      (a, b) =>
        Number(a.own > 0) - Number(b.own > 0) || b.fall - a.fall || b.foes - a.foes || (a.squad < b.squad ? -1 : 1),
    );
}
