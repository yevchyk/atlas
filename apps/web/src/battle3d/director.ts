import type { FieldSide, FieldView, Squad } from "@atlas/battle/field";

/** Squads worth looking at together; the first two are the ones that matter most. */
export interface Act {
  /** Names the pair the act is about: the eye stays with it as long as it lasts. */
  key: string;
  /** Whether blows are being exchanged there. */
  hot: boolean;
  squads: Squad[];
}

/** Fights so close to one another are one picture, centimetres. */
const TOGETHER = 4200;
/** How much more there must be to see elsewhere before the eye leaves a fight that still goes on. */
const BETTER = 1.6;

const gap = (a: Squad, b: Squad) => Math.hypot(a.x - b.x, a.y - b.y);
const share = (s: Squad) => s.hp / Math.max(1, s.maxHp);

interface Pair {
  own: Squad;
  foe: Squad;
  weight: number;
}

const keyOf = (p: Pair) => `${p.own.id}|${p.foe.id}`;

/** Everybody who fights hand to hand, each two once. */
function fights(own: readonly Squad[], foes: readonly Squad[]): Pair[] {
  const pairs: Pair[] = [];
  for (const a of own) {
    for (const b of foes) {
      if (a.fighting !== b.id && b.fighting !== a.id) continue;
      // Fresh squads and heroes make a better picture than the last three men of a rout.
      const weight = share(a) + share(b) + (a.hero || b.hero ? 0.8 : 0);
      pairs.push({ own: a, foe: b, weight });
    }
  }
  return pairs;
}

/**
 * What a battle should be watched by right now: the fight with the most in it and whoever fights next to it, or,
 * while nobody fights, the two squads that will meet first. Whoever leads a squad sees that squad and its enemy,
 * whatever happens elsewhere. `last` is the act shown a moment ago: the eye does not jump between two fights that
 * are equally good. Null when one of the sides has nobody left on the field.
 */
export function actOf(
  now: Pick<FieldView, "squads">,
  side: FieldSide,
  chosen: ReadonlySet<string> = new Set(),
  last: string | null = null,
): Act | null {
  const line = now.squads.filter((s) => s.status === "line");
  const [all, foes] = [line.filter((s) => s.side === side), line.filter((s) => s.side !== side)];
  const led = all.filter((s) => chosen.has(s.id));
  const own = led.length > 0 ? led : all;
  const hot = fights(own, foes);
  if (hot.length > 0) {
    const best = hot.reduce((a, b) => (b.weight > a.weight ? b : a));
    const old = hot.find((p) => keyOf(p) === last);
    const lead = old && best.weight < old.weight * BETTER ? old : best;
    const near = hot.filter((p) => p !== lead && gap(p.own, lead.own) < TOGETHER && gap(p.foe, lead.own) < TOGETHER);
    return { key: keyOf(lead), hot: true, squads: [...new Set([lead, ...near].flatMap((p) => [p.own, p.foe]))] };
  }
  let next: Pair | null = null;
  for (const a of own) {
    for (const b of foes) {
      // Whom it was sent at or shoots at matters more than who stands closest.
      const busy = led.length > 0 && (a.shooting === b.id || (a.order.kind === "attack" && a.order.target === b.id));
      const weight = -gap(a, b) + (busy ? 1e6 : 0);
      if (!next || weight > next.weight) next = { own: a, foe: b, weight };
    }
  }
  return next && { key: keyOf(next), hot: false, squads: [next.own, next.foe] };
}
