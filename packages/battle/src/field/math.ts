/**
 * Whole-number geometry. Server and phones must agree to the last digit, so there are no sines or angles
 * here: positions are centimetres, a facing is one of 16 directions (0 = north, clockwise; y grows south).
 */

export interface Point {
  x: number;
  y: number;
}

/** Directions as whole vectors a thousand long. */
export const compass: ReadonlyArray<readonly [number, number]> = [
  [0, -1000],
  [383, -924],
  [707, -707],
  [924, -383],
  [1000, 0],
  [924, 383],
  [707, 707],
  [383, 924],
  [0, 1000],
  [-383, 924],
  [-707, 707],
  [-924, 383],
  [-1000, 0],
  [-924, -383],
  [-707, -707],
  [-383, -924],
];

/** Division that drops the remainder towards zero: the same for both sides of a mirrored field. */
export const div = (a: number, b: number): number => Math.trunc(a / b);
export const pct = (value: number, percent: number): number => div(value * percent, 100);
export const clamp = (x: number, low: number, high: number): number => Math.min(high, Math.max(low, x));

/** Whole square root, exact on every machine. */
export function root(n: number): number {
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

export const distance = (a: Point, b: Point): number => root((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

/** The compass direction closest to a vector. */
export function facing(dx: number, dy: number): number {
  let best = 0;
  let most = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < 16; i++) {
    const [cx, cy] = compass[i] as readonly [number, number];
    const dot = cx * dx + cy * dy;
    if (dot > most) {
      most = dot;
      best = i;
    }
  }
  return best;
}

/** How many steps apart two facings are: 0 = the same, 8 = opposite. */
export function facingGap(a: number, b: number): number {
  const d = (((a - b) % 16) + 16) % 16;
  return d > 8 ? 16 - d : d;
}

/** Turns `from` towards `to` by at most `steps`. */
export function turnTo(from: number, to: number, steps: number): number {
  const d = (((to - from) % 16) + 16) % 16;
  if (d === 0) return from;
  const turn = d <= 8 ? Math.min(d, steps) : -Math.min(16 - d, steps);
  return (((from + turn) % 16) + 16) % 16;
}

/** A point `length` away from `from` in a compass direction. */
export function ahead(from: Point, dir: number, length: number): Point {
  const [x, y] = compass[((dir % 16) + 16) % 16] as readonly [number, number];
  return { x: from.x + div(x * length, 1000), y: from.y + div(y * length, 1000) };
}

/** The point `length` along the way from `a` to `b`, not past `b`. */
export function towards(a: Point, b: Point, length: number): Point {
  const d = distance(a, b);
  if (d <= length || d === 0) return { x: b.x, y: b.y };
  return { x: a.x + div((b.x - a.x) * length, d), y: a.y + div((b.y - a.y) * length, d) };
}
