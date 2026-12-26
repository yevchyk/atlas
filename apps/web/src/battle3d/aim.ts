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
import type { TagAim } from "./tags";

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

/** What a harmful circle does. */
export interface Harm {
  /** Enemies who will burn for most of its time, not only for the first moment. */
  foes: number;
  /** How many enemies will fall in all, and in every squad that is touched, if they go on as they go now. */
  fall: number;
  falls: ReadonlyMap<string, number>;
  /** Friends who might be caught. */
  own: number;
}

/** Whom a harmful circle would catch if it fell there. */
export function caughtAt(
  view: Pick<FieldView, "squads">,
  side: FieldSide,
  context: FieldContext,
  at: Place,
  { size, power, ticks }: { size: number; power: number; ticks: number },
): Harm {
  const men = (of: Squad[]) =>
    of.reduce((sum, s) => {
      const troop = context.troops[s.troop];
      return troop ? sum + fightersOf(s, troop) : sum;
    }, 0);
  const line = view.squads.filter(inLine);
  const times = Array.from({ length: ticks }, (_, i) => i);
  const inside = (s: Squad, reach: number) => times.filter((t) => gap(soon(s, view, t, context), at) < reach).length;
  const foes = line.filter((s) => s.side !== side);
  const falls = new Map<string, number>();
  for (const s of foes) {
    const troop = context.troops[s.troop];
    const burning = inside(s, size);
    if (troop && burning > 0) falls.set(s.id, burnt(s, troop, power, burning));
  }
  return {
    foes: men(foes.filter((s) => inside(s, size * DEEP) * 2 > ticks)),
    fall: [...falls.values()].reduce((sum, n) => sum + n, 0),
    falls,
    own: men(line.filter((s) => s.side === side && inside(s, size) > 0)),
  };
}

export interface Mark extends Harm {
  /** The enemy in the middle of the circle. */
  squad: string;
  at: Place;
}

/**
 * Under every enemy how many of that very squad will fall: where the best circle burns all of them together, elsewhere
 * if the fire falls on this one.
 */
export function aimWords(marks: readonly Mark[]): Map<string, TagAim> {
  const words = new Map<string, TagAim>();
  const say = (n: number) => (n > 0 ? `−${n}` : "лише обпече");
  for (const m of marks)
    words.set(
      m.squad,
      m.own > 0 ? { text: "свої поруч!", tone: "own" } : { text: say(m.falls.get(m.squad) ?? 0), tone: "plain" },
    );
  const best = marks[0];
  if (best?.own === 0) for (const [squad, n] of best.falls) words.set(squad, { text: say(n), tone: "best" });
  return words;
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
