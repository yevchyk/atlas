/** A rectangle on the screen: left, right, top, bottom. */
type Box = readonly [number, number, number, number];

export interface Plate {
  id: string;
  /** The point over the roof the plate hangs over. */
  x: number;
  y: number;
  /** Size of the whole plate. */
  w: number;
  h: number;
  /** The more urgent one keeps its place. */
  weight: number;
  /** The last time there was no room for the whole of it. */
  small: boolean;
  /** Looks for room above and below: a name, or what is beyond the edge of the picture. */
  moves: boolean;
  /** Has a sign to shrink to. */
  sign: boolean;
}

export interface Spot {
  x: number;
  y: number;
  /** Only the sign has found room. */
  mini: boolean;
}

const shifts = [0, 14, -14, 28, -28, 42, -42, 56, -56, 70, -70];
/** A sign stays close to its house: farther away it would name another one. */
const nudges = [0, -9, 9, -18, 18];
/** Half of the width of a sign. */
const half = 17;
/** A thing of the green, from its top down, takes so much of the picture. */
const thing = { half: 15, high: 34 };

const within = (x: number, from: number, to: number) => Math.max(from, Math.min(to, x));

/**
 * Finds room for plates that must not lie on each other. The less urgent one shrinks to its sign, and a sign
 * without room waits until one looks closer: it has no spot. A plate that may move does not cover the `things` the
 * player has put on the green, as long as there is another place for it.
 */
export function layPlates(
  plates: readonly Plate[],
  field: { right: number; top: number; low: number },
  things: readonly { x: number; y: number }[] = [],
): Map<string, Spot> {
  const taken: Box[] = [];
  const clear = (boxes: readonly Box[], [l, r, up, down]: Box) =>
    !boxes.some(([a, b, c, d]) => l < b && r > a && up < d && down > c);
  const free = (box: Box) => clear(taken, box);
  const dear = things.map(({ x, y }): Box => [x - thing.half, x + thing.half, y, y + thing.high]);
  const spots = new Map<string, Spot>();
  for (const p of [...plates].sort((a, b) => b.weight - a.weight)) {
    // A plate that has just shrunk wants more room before it opens again: nothing blinks.
    const gap = p.small ? 9 : 2;
    const x = Math.min(field.right - p.w / 2 - 6, Math.max(p.w / 2 + 6, p.x));
    const y = Math.max(field.top + p.h + 4, p.y);
    const plate = (at: number): Box => [x - p.w / 2 - gap, x + p.w / 2 + gap, at - p.h - gap, at + gap];
    const room = (p.moves ? shifts : [0])
      .map((d) => y + d)
      .filter((v) => v > field.top + p.h && v < field.low && free(plate(v)));
    const at = room.find((v) => clear(dear, plate(v))) ?? room[0];
    if (at !== undefined) {
      taken.push(plate(at));
      spots.set(p.id, { x, y: at, mini: false });
      continue;
    }
    if (!p.sign) continue;
    const middle = within(p.x, half + 5, field.right - half - 5);
    const sign = (v: number): Box => [middle - half, middle + half, v - 2 * half - 2, v];
    const near = nudges.map((d) => y + d).find((v) => v > field.top + 2 * half && v < field.low && free(sign(v)));
    if (near === undefined) continue;
    taken.push(sign(near));
    spots.set(p.id, { x: middle, y: near, mini: true });
  }
  return spots;
}
