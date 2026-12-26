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
/** Of those who still walk to each other two others must be so much nearer before the eye goes over to them. */
const NEARER = 0.65;
/** On the march the eye rather goes with a crowd: every squad beside this one counts as so much of the way, centimetres. */
const CROWD = 1500;
/** One step of a fight: whoever of the last act has a new enemy so near is still the same act, centimetres. */
const HERE = 3000;

const gap = (a: Squad, b: Squad) => Math.hypot(a.x - b.x, a.y - b.y);
const share = (s: Squad) => s.hp / Math.max(1, s.maxHp);

interface Pair {
  own: Squad;
  foe: Squad;
  weight: number;
}

const keyOf = (p: Pair) => `${p.own.id}|${p.foe.id}`;
const heavier = (a: Pair, b: Pair) => (b.weight > a.weight ? b : a);

/**
 * The fight the last act has become: the same two, or one of them with somebody else, or whoever fights on that spot.
 * Partners change with every blow in a crowd, and the eye must not fly over the roofs each time they do.
 */
function heirOf(last: Act, hot: readonly Pair[]): Pair | undefined {
  const same = hot.find((p) => keyOf(p) === last.key);
  const [own, foe] = last.squads;
  if (same || !last.hot || !own || !foe) return same;
  const near = hot.filter((p) => gap(p.own, own) < HERE || gap(p.foe, foe) < HERE);
  const kin = near.filter((p) => p.own.id === own.id || p.foe.id === foe.id);
  return (kin.length > 0 ? kin : near).reduce<Pair | undefined>((a, b) => (a ? heavier(a, b) : b), undefined);
}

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
 * while nobody fights, the two squads that will meet first, rather a crowd than a lonely one. Whoever leads a squad sees that squad and its enemy,
 * whatever happens elsewhere. `last` is the act shown a moment ago: the eye does not jump between two fights that
 * are equally good, nor away from a fight that only goes on with other partners. Null when one of the sides has nobody
 * left on the field.
 */
export function actOf(
  now: Pick<FieldView, "squads">,
  side: FieldSide,
  chosen: ReadonlySet<string> = new Set(),
  last: Act | null = null,
): Act | null {
  const line = now.squads.filter((s) => s.status === "line");
  const [all, foes] = [line.filter((s) => s.side === side), line.filter((s) => s.side !== side)];
  const led = all.filter((s) => chosen.has(s.id));
  const own = led.length > 0 ? led : all;
  const hot = fights(own, foes);
  if (hot.length > 0) {
    const best = hot.reduce(heavier);
    const old = last ? heirOf(last, hot) : undefined;
    const lead = old && best.weight < old.weight * BETTER ? old : best;
    const near = hot.filter((p) => p !== lead && gap(p.own, lead.own) < TOGETHER && gap(p.foe, lead.own) < TOGETHER);
    return { key: keyOf(lead), hot: true, squads: [...new Set([lead, ...near].flatMap((p) => [p.own, p.foe]))] };
  }
  let next: Pair | null = null;
  let old: Pair | null = null;
  for (const a of own) {
    const crowd = own.filter((s) => s !== a && gap(s, a) < TOGETHER).length * CROWD;
    for (const b of foes) {
      // Whom it was sent at or shoots at matters more than who stands closest.
      const busy = led.length > 0 && (a.shooting === b.id || (a.order.kind === "attack" && a.order.target === b.id));
      const pair = { own: a, foe: b, weight: busy ? 1e6 : -Math.max(1, gap(a, b) - crowd) };
      if (!next || pair.weight > next.weight) next = pair;
      if (keyOf(pair) === last?.key) old = pair;
    }
  }
  if (next && old && next.weight < 0 && next.weight < old.weight * NEARER) next = old;
  return next && { key: keyOf(next), hot: false, squads: [next.own, next.foe] };
}
