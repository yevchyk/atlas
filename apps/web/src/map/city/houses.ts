import { createRng, type Rng } from "@atlas/shared";
import { boxAround, footprint } from "../../battle3d/town";

/**
 * The city seen from above on the home map: real outlines, old town houses.
 * Far fewer faces than the houses of the battlefield, because hundreds of them are in sight at once.
 */
export type Flat = readonly [number, number];

/** One house of a row: a wall box under one roof. Metres; `dx, dy` is the direction of its street front. */
export interface Lot {
  x: number;
  y: number;
  /** Half of the front, half of the depth. */
  a: number;
  b: number;
  dx: number;
  dy: number;
  /** Height of the walls and of the roof over them. */
  wall: number;
  roof: number;
  /** Roof ends lean in as well. */
  hip: boolean;
  tiles: "red" | "slate";
  wash: string;
  /** Lightness of this roof: no two neighbours are quite the same. */
  tone: number;
}
export interface Spire {
  x: number;
  y: number;
  r: number;
  wall: number;
  cone: number;
}
export interface Block {
  lots: Lot[];
  spires: Spire[];
}

const washes = ["#d9c7a0", "#cdb189", "#c49c80", "#cfc8b6", "#b3b7a4", "#bba993", "#d3b795", "#a7adab"];
/** Wider than this, a house is really a block around a yard. */
const DEEP = 10;
const pick = <T>(rng: Rng, list: readonly T[]): T => list[rng.int(0, list.length - 1)] as T;
const between = (rng: Rng, a: number, b: number) => a + ((b - a) * rng.int(0, 999)) / 1000;

const areaOf = (ring: readonly Flat[]) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length] as Flat;
      return sum + x * ny - nx * y;
    }, 0) / 2,
  );

/** The same place always gets the same houses. */
const seedOf = (ring: readonly Flat[], salt: number) => {
  const [x, y] = ring[0] as Flat;
  return Math.abs(Math.round(x * 7919 + y * 104729) + salt * 31) % 2_147_483_647;
};

/**
 * What stands on one outline from the map.
 * @param outline corners in metres around the middle of the built part, y to the south
 * @param height metres from the map data
 * @param salt changes the picture together with the place (the middle of the built part)
 */
export function raise(outline: readonly Flat[], height: number, salt = 0): Block {
  const ring = footprint(
    outline.flatMap(([x, y]) => [x * 100, y * 100]),
    0,
  );
  const block: Block = { lots: [], spires: [] };
  const area = ring.length < 3 ? 0 : areaOf(ring);
  if (area < 14) return block;
  const rng = createRng(seedOf(ring, salt));
  const box = boxAround(ring);
  // Modern towers come down to an old town, sheds stay sheds.
  const wall = Math.min(13, Math.max(2.8, height * 0.82));
  const full = area / (4 * box.a * box.b);
  if (full > 0.72 && box.b <= DEEP * 0.95) row(block.lots, rng, box, wall);
  else around(block.lots, rng, ring, wall);
  if (area > 900 && rng.int(0, 99) < 38) {
    const [x, y] = ring[rng.int(0, ring.length - 1)] as Flat;
    const r = between(rng, 1.9, 2.7);
    block.spires.push({
      x: x + Math.sign(box.x - x) * r * 0.5,
      y: y + Math.sign(box.y - y) * r * 0.5,
      r,
      wall: wall + between(rng, 3, 6),
      cone: between(rng, 6, 9),
    });
  }
  return block;
}

const roofOf = (half: number, rng: Rng) => Math.min(7.5, Math.max(1.6, half * between(rng, 0.85, 1.15)));

/** A long house is several houses wall to wall. */
function row(out: Lot[], rng: Rng, box: ReturnType<typeof boxAround>, wall: number): void {
  const n = box.a * 2 > 17 && box.b > 3 ? Math.round((box.a * 2) / between(rng, 9, 13)) : 1;
  const wide = (box.a * 2) / n;
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) * wide - box.a;
    out.push(
      lot(rng, {
        x: box.x + box.dx * s,
        y: box.y + box.dy * s,
        a: wide / 2,
        b: box.b,
        dx: box.dx,
        dy: box.dy,
        wall: n > 1 ? wall + between(rng, -1.2, 1.2) : wall,
        hip: n === 1 && rng.int(0, 99) < 30,
      }),
    );
  }
}

/** Rows of houses along every side of a block; the middle stays a yard. */
function around(out: Lot[], rng: Rng, ring: readonly Flat[], wall: number): void {
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length] as Flat;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (long < 6) return;
    const [dx, dy] = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
    const n = Math.max(1, Math.round(long / between(rng, 9, 13)));
    for (let k = 0; k < n; k++) {
      const s = ((k + 0.5) / n) * long;
      out.push(
        lot(rng, {
          // The outside is to the right of the way, so the house stands to the left.
          x: p[0] + dx * s + dy * (DEEP / 2),
          y: p[1] + dy * s - dx * (DEEP / 2),
          a: long / n / 2,
          b: DEEP / 2,
          dx,
          dy,
          wall: wall + between(rng, -1.2, 1.2),
          hip: false,
        }),
      );
    }
  });
}

function lot(rng: Rng, base: Omit<Lot, "roof" | "tiles" | "wash" | "tone">): Lot {
  return {
    ...base,
    wall: Math.max(2.6, base.wall),
    roof: roofOf(base.b, rng),
    tiles: rng.int(0, 99) < 66 ? "red" : "slate",
    wash: pick(rng, washes),
    tone: between(rng, 0.82, 1.1),
  };
}

/** Points inside a wood or a park, the same ones every time, about `metres` apart. */
export function sow(ring: readonly Flat[], metres: number, most: number): Flat[] {
  if (ring.length < 3) return [];
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const out: Flat[] = [];
  for (let gx = Math.floor(x0 / metres); gx * metres < x1; gx++) {
    for (let gy = Math.floor(y0 / metres); gy * metres < y1; gy++) {
      if (out.length >= most) return out;
      const h = Math.abs(Math.imul(gx * 374761 + gy * 668265 + 97, 1274126177)) >>> 0;
      const at: Flat = [(gx + 0.15 + (h % 1000) / 1430) * metres, (gy + 0.15 + ((h >>> 10) % 1000) / 1430) * metres];
      if (within(ring, at)) out.push(at);
    }
  }
  return out;
}

export function within(ring: readonly Flat[], [x, y]: Flat): boolean {
  let odd = false;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length] as Flat;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  });
  return odd;
}
