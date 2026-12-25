import { createRng, type FieldMap, type Rng } from "@atlas/shared";
import { Color, Group, type Material, Mesh, MeshStandardMaterial, type Texture } from "three";
import { Cutaway, type Unit } from "./cutaway";
import { within } from "./footing";
import { Shape, type Vec } from "./shape";
import { cutHouses } from "./sight";
import { type SurfaceName, surface, windowPictures } from "./tiles";

type Flat = readonly [number, number];
type Building = FieldMap["buildings"][number];

/** Faces of one city, sorted by what they are made of. */
class Stock {
  readonly plaster = new Shape();
  readonly timber = new Shape();
  readonly stone = new Shape();
  readonly red = new Shape();
  readonly slate = new Shape();
  readonly planks = new Shape();
  readonly window = new Shape();
  readonly metal = new Shape();
  private readonly units: Array<Pick<Unit, "rings" | "left">> = [];

  /** `empty`: rooms without furniture, for a slow phone. */
  constructor(private readonly empty = false) {}

  private get shapes(): Shape[] {
    const { plaster, timber, stone, red, slate, planks, window, metal } = this;
    return [plaster, timber, stone, red, slate, planks, window, metal];
  }

  /** All that is built from now on is one house: it opens apart from the others when it hides somebody. */
  unit(rings: ReadonlyArray<readonly Flat[]>, o: { rooms?: boolean; left?: number; home?: Box } = {}): void {
    const left = o.left ?? 2.2;
    this.units.push({ rings, left });
    for (const shape of this.shapes) shape.unit = this.units.length;
    if (o.rooms ?? true) for (const ring of rings) rooms(this, ring, left);
    if (o.home && !this.empty) furnish(this, o.home, left);
  }

  /** All that is built from now on is never opened. */
  common(): void {
    for (const shape of this.shapes) shape.unit = 0;
  }

  /** The houses with their heights: roofs and chimneys above four fifths hide nobody. */
  houses(): Unit[] {
    return this.units.map((unit, i) => ({
      ...unit,
      high: Math.max(unit.left + 0.5, 0.8 * Math.max(...this.shapes.map((shape) => shape.peak(i + 1)))),
    }));
  }
}

/** The names of the shapes of a stock: what a face can be made of. */
export type PartOf<T> = { [K in keyof T]: T[K] extends Shape ? K : never }[keyof T];

/** Old city lime washes: faded, never bright. */
const washes = ["#e4d3ac", "#d9b98a", "#cfa58a", "#d8d2c2", "#b9bfae", "#c2b3a0", "#dcc3a4", "#aab3b5", "#c98f74"];
const roofTints = ["#ffffff", "#e9d8cc", "#f4e4d2", "#d8d0c8"];

const pick = <T>(rng: Rng, list: readonly T[]): T => list[rng.int(0, list.length - 1)] as T;
const between = (rng: Rng, a: number, b: number) => a + ((b - a) * rng.int(0, 999)) / 1000;

const areaOf = (p: readonly Flat[]) =>
  p.reduce((sum, [x, y], i) => {
    const [nx, ny] = p[(i + 1) % p.length] as Flat;
    return sum + x * ny - nx * y;
  }, 0) / 2;

/** Metres around the middle of the field, against the clock as seen from above; needless points removed. */
export function footprint(outline: readonly number[], size: number): Flat[] {
  let points: Flat[] = [];
  for (let i = 0; i + 1 < outline.length; i += 2) {
    points.push([((outline[i] as number) - size / 2) / 100, ((outline[i + 1] as number) - size / 2) / 100]);
  }
  for (let round = 0; round < 3; round++) {
    points = points.filter((p, i) => {
      const a = points[(i + points.length - 1) % points.length] as Flat;
      const b = points[(i + 1) % points.length] as Flat;
      const [ux, uy] = [p[0] - a[0], p[1] - a[1]];
      const [vx, vy] = [b[0] - p[0], b[1] - p[1]];
      const [lu, lv] = [Math.hypot(ux, uy), Math.hypot(vx, vy)];
      if (lu < 0.5) return false;
      return Math.abs(ux * vy - uy * vx) > 0.09 * lu * lv || ux * vx + uy * vy < 0;
    });
  }
  // Against the clock as seen from above: the outside is to the right of the way.
  return areaOf(points) > 0 ? points.reverse() : points;
}

interface Box {
  x: number;
  y: number;
  /** Half sizes along and across the longer side, and its direction. */
  a: number;
  b: number;
  dx: number;
  dy: number;
}

/** The smallest rectangle around a footprint. */
export function boxAround(points: readonly Flat[]): Box {
  let best: Box = { x: 0, y: 0, a: 1, b: 1, dx: 1, dy: 0 };
  let least = Infinity;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] as Flat;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (long < 1) return;
    const [dx, dy] = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
    const along = points.map(([x, y]) => x * dx + y * dy);
    const across = points.map(([x, y]) => -x * dy + y * dx);
    const [l0, l1, c0, c1] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
    const size = (l1 - l0) * (c1 - c0);
    if (size >= least) return;
    least = size;
    const [ml, mc] = [(l0 + l1) / 2, (c0 + c1) / 2];
    best = { x: ml * dx - mc * dy, y: ml * dy + mc * dx, a: (l1 - l0) / 2, b: (c1 - c0) / 2, dx, dy };
  });
  return best.a >= best.b ? best : { ...best, a: best.b, b: best.a, dx: -best.dy, dy: best.dx };
}

/** Moves every side of a footprint inwards (outwards when negative), with mitred corners. */
function inset(points: readonly Flat[], by: number): Flat[] {
  return points.map((p, i) => {
    const a = points[(i + points.length - 1) % points.length] as Flat;
    const b = points[(i + 1) % points.length] as Flat;
    const [l1, l2] = [Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, Math.hypot(b[0] - p[0], b[1] - p[1]) || 1];
    // These look outwards, to the right of the way.
    const [n1x, n1y] = [-(p[1] - a[1]) / l1, (p[0] - a[0]) / l1];
    const [n2x, n2y] = [-(b[1] - p[1]) / l2, (b[0] - p[0]) / l2];
    const k = 1 + n1x * n2x + n1y * n2y;
    const s = by / Math.max(k, 0.45);
    return [p[0] - (n1x + n2x) * s, p[1] - (n1y + n2y) * s] as const;
  });
}

/** What is under a roof: thick walls and a floor of boards. Seen only while the house is open. */
function rooms(stock: Stock, ring: readonly Flat[], high: number): void {
  const inner = inset(ring, 0.5);
  lid(stock.planks.dye("#8a7356"), inner, 0.06);
  stock.stone.dye("#e2d6bd");
  ring.forEach((a, i) => {
    const j = (i + 1) % ring.length;
    stock.stone.opened(a, ring[j] as Flat, inner[j] as Flat, inner[i] as Flat, high);
  });
}

/** Inner walls with a doorway, a stove, a table and beds. They are always there, under the roof. */
function furnish(stock: Stock, b: Box, high: number): void {
  const rng = createRng(Math.abs(Math.round(b.x * 31 + b.y * 57)) + 7);
  const at = (s: number, t: number): Flat => [b.x + b.dx * s - b.dy * t, b.y + b.dy * s + b.dx * t];
  const yaw = Math.atan2(-b.dy, b.dx);
  const [w, d] = [b.a - 0.5, b.b - 0.5];
  if (w < 1.6 || d < 1.4) return;
  const partition = (s: number, from: number, to: number) => {
    const [p, q, r, l] = [at(s - 0.12, from), at(s - 0.12, to), at(s + 0.12, to), at(s + 0.12, from)];
    if (to - from < 0.4) return;
    stock.stone.dye("#d8ccb4");
    stock.stone.opened(p, q, r, l, high).opened(r, l, p, q, high);
  };
  const count = Math.max(1, Math.round((w * 2) / 5.5));
  for (let i = 1; i < count; i++) {
    const s = -w + ((w * 2) / count) * i;
    const door = between(rng, -0.4, 0.4) * d;
    partition(s, -d, door - 0.55);
    partition(s, door + 0.55, d);
  }
  const put = (shape: Shape, s: number, t: number, wide: number, tall: number, deep: number, y = 0.06) => {
    const [x, z] = at(s, t);
    shape.box(x, y, z, wide, tall, deep, yaw);
  };
  for (let i = 0; i < count; i++) {
    const middle = -w + ((w * 2) / count) * (i + 0.5);
    const half = w / count - 0.3;
    const side = rng.int(0, 1) ? 1 : -1;
    if (i % 2 === 0) {
      // The stove in the corner, a table with benches in the middle.
      put(stock.plaster.dye("#e8dfcc"), middle - half + 0.75, side * (d - 0.75), 1.4, 1.5, 1.4);
      put(stock.stone.dye("#55483c"), middle - half + 0.75, side * (d - 1.48), 0.6, 0.6, 0.12, 0.3);
      put(stock.planks.dye("#a07c52"), middle + half * 0.25, -side * d * 0.25, 1.7, 0.78, 0.85);
      for (const o of [-0.8, 0.8])
        put(stock.planks.dye("#7d6040"), middle + half * 0.25, -side * d * 0.25 + o, 1.6, 0.44, 0.34);
    } else {
      // A bed under a woven blanket and a chest at its foot.
      put(stock.planks.dye("#7d6040"), middle, side * (d - 0.65), 2, 0.4, 1.1);
      put(
        stock.plaster.dye(pick(rng, ["#8e2b27", "#36506a", "#7a6a3a", "#5d6b45"])),
        middle + 0.2,
        side * (d - 0.65),
        1.5,
        0.2,
        1.12,
        0.44,
      );
      put(stock.plaster.dye("#e8dfcc"), middle - 0.75, side * (d - 0.65), 0.4, 0.22, 0.8, 0.44);
      put(stock.planks.dye("#6b4a30"), middle + half * 0.4, -side * (d - 0.4), 1.1, 0.6, 0.6);
    }
  }
}

/** The great hall of a keep: a carpet to the high seat, long tables, barrels in the towers. */
function feastHall(stock: Stock, b: Box): void {
  const at = (s: number, t: number): Flat => [b.x + b.dx * s - b.dy * t, b.y + b.dy * s + b.dx * t];
  const yaw = Math.atan2(-b.dy, b.dx);
  const [w, d] = [b.a - 0.5, b.b - 0.5];
  const put = (shape: Shape, s: number, t: number, wide: number, tall: number, deep: number, y = 0.06) => {
    const [x, z] = at(s, t);
    shape.box(x, y, z, wide, tall, deep, yaw);
  };
  put(stock.plaster.dye("#8e2b27"), 0, 0, w * 1.9, 0.04, 1.7);
  put(stock.stone.dye("#b9ad98"), -w + 1.1, 0, 2, 0.4, 3);
  put(stock.planks.dye("#7a5636"), -w + 0.8, 0, 0.9, 0.9, 1.1, 0.46);
  put(stock.planks.dye("#7a5636"), -w + 0.4, 0, 0.22, 2.2, 1.2, 0.46);
  for (const side of [-1, 1]) {
    put(stock.planks.dye("#a07c52"), 0.8, side * d * 0.52, w * 1.1, 0.8, 1);
    for (const o of [-0.95, 0.95]) put(stock.planks.dye("#7d6040"), 0.8, side * d * 0.52 + o, w * 1.05, 0.45, 0.35);
  }
}

/** Something round, as a ring of corners. */
const round = (x: number, y: number, r: number): Flat[] =>
  Array.from({ length: 12 }, (_, i) => {
    const a = (-i / 12) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  });

interface WallStyle {
  shape: Shape;
  /** Height of one storey; windows sit in the middle of each. */
  storey: number;
  /** Metres between windows; 0 leaves the wall blind. */
  every: number;
  size: Flat;
  lit: number;
}

function wall(stock: Stock, rng: Rng, from: Flat, to: Flat, y0: number, y1: number, style: WallStyle): void {
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (long < 0.2) return;
  const foot = y0 < 0.3 ? 0.62 : 0.9;
  style.shape.face(
    [
      [from[0], y0, from[1]],
      [to[0], y0, to[1]],
      [to[0], y1, to[1]],
      [from[0], y1, from[1]],
    ],
    [foot, foot, 1, 1],
    [rng.int(0, 8), 0],
  );
  if (!style.every) return;
  const n = Math.floor((long - 0.7) / style.every);
  const floors = Math.max(1, Math.round((y1 - y0) / style.storey));
  const step = (y1 - y0) / floors;
  const [dx, dy] = [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
  // Outwards is to the right of the way.
  const [ox, oy] = [-dy * 0.05, dx * 0.05];
  const [w, h] = style.size;
  for (let f = 0; f < floors; f++) {
    const base = y0 + f * step + (step - h) * 0.55;
    for (let i = 0; i < n; i++) {
      const at = long / 2 + (i - (n - 1) / 2) * style.every;
      const lit = rng.int(0, 99) < style.lit * 100 ? 0.5 : 0;
      const p = (s: number, y: number): Vec => [from[0] + dx * (at + s) + ox, y, from[1] + dy * (at + s) + oy];
      stock.window.picture(p(-w / 2, base), p(w / 2, base), p(w / 2, base + h), p(-w / 2, base + h), [
        lit,
        0,
        lit + 0.5,
        1,
      ]);
    }
  }
}

function walls(
  stock: Stock,
  rng: Rng,
  points: readonly Flat[],
  y0: number,
  y1: number,
  style: WallStyle | ((i: number) => WallStyle),
) {
  points.forEach((p, i) => {
    wall(
      stock,
      rng,
      p,
      points[(i + 1) % points.length] as Flat,
      y0,
      y1,
      typeof style === "function" ? style(i) : style,
    );
  });
}

/** A flat band that sticks out: cornices, plinths, ledges. */
function band(shape: Shape, points: readonly Flat[], y: number, high: number, out: number): void {
  const wide = inset(points, -out);
  points.forEach((_, i) => {
    const j = (i + 1) % points.length;
    const [a, b] = [wide[i] as Flat, wide[j] as Flat];
    const [c, d] = [points[i] as Flat, points[j] as Flat];
    shape.face([
      [a[0], y, a[1]],
      [b[0], y, b[1]],
      [b[0], y + high, b[1]],
      [a[0], y + high, a[1]],
    ]);
    shape.face([
      [a[0], y + high, a[1]],
      [b[0], y + high, b[1]],
      [d[0], y + high + 0.02, d[1]],
      [c[0], y + high + 0.02, c[1]],
    ]);
  });
}

const cornersOf = (b: Box, out = 0): Flat[] => {
  const at = (s: number, t: number): Flat => [
    b.x + b.dx * s * (b.a + out) - b.dy * t * (b.b + out),
    b.y + b.dy * s * (b.a + out) + b.dx * t * (b.b + out),
  ];
  const ring = [at(-1, -1), at(-1, 1), at(1, 1), at(1, -1)];
  return areaOf(ring) > 0 ? ring.reverse() : ring;
};

/** A steep roof over a rectangle: gables, or hips when `hip` > 0 (metres the ridge is shorter at each end). */
function ridgeRoof(stock: Stock, roof: Shape, gable: Shape, b: Box, y: number, high: number, hip: number, eave = 0.55) {
  const at = (s: number, t: number, h: number): Vec => [b.x + b.dx * s - b.dy * t, h, b.y + b.dy * s + b.dx * t];
  const drop = (eave * high) / b.b;
  const [ea, eb] = [b.a + (hip > 0 ? eave : 0.35), b.b + eave];
  const low = y - drop;
  const top = y + high;
  const ridge = b.a + (hip > 0 ? 0 : 0.35) - hip;
  const slope = [at(-ea, eb, low), at(ea, eb, low), at(ridge, 0, top), at(-ridge, 0, top)] as const;
  const other = [at(ea, -eb, low), at(-ea, -eb, low), at(-ridge, 0, top), at(ridge, 0, top)] as const;
  roof.face(slope, [0.86, 0.86, 1.06, 1.06]).face(other, [0.86, 0.86, 1.06, 1.06]);
  if (hip > 0) {
    roof.face([at(ea, eb, low), at(ea, -eb, low), at(ridge, 0, top)], [0.86, 0.86, 1.06]);
    roof.face([at(-ea, -eb, low), at(-ea, eb, low), at(-ridge, 0, top)], [0.86, 0.86, 1.06]);
  } else {
    gable.face([at(b.a, b.b, y), at(b.a, -b.b, y), at(b.a, 0, top - 0.05)]);
    gable.face([at(-b.a, -b.b, y), at(-b.a, b.b, y), at(-b.a, 0, top - 0.05)]);
    // Barge boards along the gable.
    const beam = stock.planks.dye("#7a6048");
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        const e = s * ea;
        const i = s * (ea - 0.3);
        const quad = [at(e, t * eb, low - 0.28), at(e, t * eb, low + 0.04), at(e, 0, top + 0.06), at(e, 0, top - 0.3)];
        const inner = [at(i, t * eb, low - 0.28), at(i, t * eb, low + 0.04), at(i, 0, top + 0.06), at(i, 0, top - 0.3)];
        beam.face(s * t > 0 ? quad : [...quad].reverse());
        beam.face(s * t > 0 ? [...inner].reverse() : inner);
      }
    }
  }
  // Dark underside of the eaves.
  stock.planks.dye("#5a4736");
  stock.planks.face([at(-ea, eb, low), at(-b.a, b.b, y - 0.02), at(b.a, b.b, y - 0.02), at(ea, eb, low)]);
  stock.planks.face([at(ea, -eb, low), at(b.a, -b.b, y - 0.02), at(-b.a, -b.b, y - 0.02), at(-ea, -eb, low)]);
  // The ridge.
  if (ridge > 0.3) {
    const r = 0.16;
    roof.dye("#c9b8a8");
    roof.face([
      at(-ridge, r, top - 0.03),
      at(ridge, r, top - 0.03),
      at(ridge, 0, top + 0.14),
      at(-ridge, 0, top + 0.14),
    ]);
    roof.face([
      at(ridge, -r, top - 0.03),
      at(-ridge, -r, top - 0.03),
      at(-ridge, 0, top + 0.14),
      at(ridge, 0, top + 0.14),
    ]);
  }
}

function chimney(stock: Stock, rng: Rng, x: number, z: number, y: number, high: number, yaw: number) {
  const w = between(rng, 0.7, 1);
  stock.stone.dye("#b08f7c").box(x, y, z, w, high, w * 0.8, yaw);
  stock.stone.dye("#8a7d70").box(x, y + high, z, w + 0.24, 0.18, w * 0.8 + 0.24, yaw);
  stock.stone.dye("#3a3430").box(x, y + high + 0.18, z, w * 0.55, 0.28, w * 0.4, yaw);
}

/** A little window house on the slope of a roof. */
function dormer(stock: Stock, roof: Shape, b: Box, s: number, t: number, y: number, run: number, lit: boolean) {
  const at = (ds: number, dt: number, h: number): Vec => {
    const [ls, lt] = [s + ds, t * dt];
    return [b.x + b.dx * ls - b.dy * lt, h, b.y + b.dy * ls + b.dx * lt];
  };
  const [w, h] = [0.62, 1.25];
  const front = b.b * 0.72;
  const back = Math.max(0, front - run);
  const turn = (f: Vec[]) => (t > 0 ? f : f.reverse());
  const wallShape = stock.plaster.dye("#cdbfa4");
  wallShape.face(
    turn([at(-w, front, y), at(w, front, y), at(w, front, y + h), at(0, front, y + h + 0.6), at(-w, front, y + h)]),
  );
  for (const k of [-1, 1]) {
    const f = [at(k * w, front, y), at(k * w, back, y), at(k * w, back, y + h), at(k * w, front, y + h)];
    wallShape.face(k * t > 0 ? f : f.reverse());
    const r = [
      at(k * (w + 0.2), front + 0.25, y + h - 0.16),
      at(k * (w + 0.2), back, y + h - 0.16),
      at(0, back, y + h + 0.68),
      at(0, front + 0.25, y + h + 0.68),
    ];
    roof.face(k * t > 0 ? r : r.reverse());
  }
  const o = 0.05;
  const u0 = lit ? 0.5 : 0;
  const glass = [
    at(-0.42, front + o, y + 0.2),
    at(0.42, front + o, y + 0.2),
    at(0.42, front + o, y + h),
    at(-0.42, front + o, y + h),
  ] as [Vec, Vec, Vec, Vec];
  if (t > 0) stock.window.picture(...glass, [u0, 0, u0 + 0.5, 1]);
  else stock.window.picture(glass[1], glass[0], glass[3], glass[2], [u0, 0, u0 + 0.5, 1]);
}

/** A round tower with a cone roof and a gilded tip. */
function turret(
  stock: Stock,
  roof: Shape,
  x: number,
  z: number,
  y0: number,
  y1: number,
  r: number,
  cone: number,
  tint: string,
) {
  stock.stone.dye(tint).turned(
    x,
    0,
    z,
    [
      [r * 1.08, y0],
      [r, y0 + 0.8],
      [r, y1 - 0.7],
      [r * 1.16, y1 - 0.3],
      [r * 1.16, y1],
    ],
    12,
  );
  roof.dye("#ffffff").turned(
    x,
    0,
    z,
    [
      [r * 1.42, y1 - 0.25],
      [r * 0.82, y1 + cone * 0.36],
      [r * 0.3, y1 + cone * 0.76],
      [0.02, y1 + cone],
    ],
    12,
  );
  stock.metal.dye("#c9a04e").turned(
    x,
    y1 + cone - 0.15,
    z,
    [
      [0.05, 0],
      [0.05, 0.5],
      [0.2, 0.72],
      [0.05, 0.95],
      [0.01, 1.7],
    ],
    6,
  );
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.6;
    const [sx, cz] = [Math.sin(a), Math.cos(a)];
    const p = (s: number, y: number): Vec => [x + sx * (r + 0.04) + cz * s, y, z + cz * (r + 0.04) - sx * s];
    const y = y1 - 2.3;
    if (y > y0)
      stock.window.picture(p(-0.32, y), p(0.32, y), p(0.32, y + 1.2), p(-0.32, y + 1.2), [
        i % 2 ? 0.5 : 0,
        0,
        i % 2 ? 1 : 0.5,
        1,
      ]);
  }
}

/** Onion dome of a church, copper green with a gilded cross. */
function dome(stock: Stock, x: number, z: number, y: number, r: number) {
  stock.metal.dye("#6d8f80").turned(
    x,
    y,
    z,
    [
      [r * 0.92, 0],
      [r * 1.22, r * 0.5],
      [r * 1.28, r * 0.95],
      [r * 1.02, r * 1.5],
      [r * 0.5, r * 2],
      [r * 0.17, r * 2.5],
      [r * 0.1, r * 2.9],
    ],
    14,
  );
  const gold = stock.metal.dye("#d0a84f");
  gold.turned(
    x,
    y + r * 2.85,
    z,
    [
      [0.1, 0],
      [0.24, 0.2],
      [0.1, 0.42],
    ],
    8,
  );
  gold.box(x, y + r * 2.85 + 0.35, z, 0.1, 1.7, 0.1);
  gold.box(x, y + r * 2.85 + 1.35, z, 0.95, 0.1, 0.1);
}

const simple = (points: readonly Flat[], b: Box) => -areaOf(points) / (4 * b.a * b.b) > 0.8;

function house(stock: Stock, rng: Rng, b: Box, height: number) {
  stock.unit([cornersOf(b)], { home: b });
  const roof = rng.int(0, 99) < 68 ? stock.red : stock.slate;
  const tint = pick(rng, roofTints);
  const wash = pick(rng, washes);
  const storeys = height > 4.6 || (b.a > 5 && rng.int(0, 99) < 45) ? 2 : 1;
  const ring = cornersOf(b);
  const low = 0.55;
  band(stock.stone.dye("#a59a88"), ring, 0, low, 0.12);
  const ground = { shape: stock.plaster.dye(wash), storey: 3, every: 2.7, size: [0.95, 1.25], lit: 0.3 } as const;
  walls(stock, rng, ring, low * 0.5, 3.1, ground);
  let top = 3.1;
  let body = b;
  if (storeys === 2) {
    // The upper floor hangs over the street on beams.
    body = { ...b, a: b.a + 0.35, b: b.b + 0.35 };
    const upper = cornersOf(body);
    band(stock.planks.dye("#6d5540"), ring, 3.02, 0.22, 0.37);
    walls(stock, rng, upper, 3.2, 5.9, {
      shape: stock.timber.dye(wash),
      storey: 2.7,
      every: 2.5,
      size: [0.85, 1.15],
      lit: 0.35,
    });
    top = 5.9;
  }
  const high = Math.min(5.6, Math.max(2.6, body.b * between(rng, 1.05, 1.35)));
  roof.dye(tint);
  const gable = storeys === 2 || rng.int(0, 1) ? stock.timber.dye(wash) : stock.plaster.dye(wash);
  ridgeRoof(stock, roof, gable, body, top, high, rng.int(0, 99) < 26 ? body.b * 0.55 : 0);
  if (rng.int(0, 99) < 80) {
    const s = between(rng, -0.6, 0.6) * body.a;
    const t = body.b * 0.35 * (rng.int(0, 1) ? 1 : -1);
    chimney(
      stock,
      rng,
      body.x + body.dx * s - body.dy * t,
      body.y + body.dy * s + body.dx * t,
      top + high * 0.45,
      high * 0.55 + 0.9,
      Math.atan2(-body.dy, body.dx),
    );
  }
  if (body.a > 5.2 && body.b > 3) {
    roof.dye(tint);
    const n = body.a > 9 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      for (const t of [1, -1])
        dormer(
          stock,
          roof,
          body,
          ((i + 0.5) / n - 0.5) * body.a * 1.3,
          t,
          top + high * 0.2,
          body.b * 0.6,
          rng.int(0, 2) === 0,
        );
    }
  }
  // A door in the middle of a long side, with a small porch roof.
  const [fx, fy] = [-b.dy, b.dx];
  const [mx, mz] = [b.x + fx * (b.b + 0.06), b.y + fy * (b.b + 0.06)];
  const yaw = Math.atan2(fx, fy);
  stock.planks.dye("#6a4a32").box(mx, 0, mz, 1.15, 2.15, 0.16, yaw);
  stock.planks.dye("#574231").box(mx + fx * 0.45, 2.35, mz + fy * 0.45, 1.9, 0.12, 1.1, yaw);
}

/** Old stone houses of a big city: cornices, a mansard with dormers, sometimes a corner turret. */
function palace(stock: Stock, rng: Rng, points: readonly Flat[], b: Box, height: number, proud: boolean) {
  const top = Math.min(11, Math.max(6.5, height));
  const wash = pick(rng, washes);
  const roof = rng.int(0, 99) < 45 ? stock.red : stock.slate;
  const tint = pick(rng, roofTints);
  const square = simple(points, b);
  const ring = square ? cornersOf(b) : points;
  stock.unit([ring], square ? { home: b } : {});
  const trim = stock.stone;
  band(trim.dye("#a2978a"), ring, 0, 0.9, 0.16);
  walls(stock, rng, ring, 0.4, 4.1, {
    shape: stock.stone.dye("#cbbfa8"),
    storey: 3.7,
    every: 2.9,
    size: [1.25, 2.1],
    lit: 0.5,
  });
  band(trim.dye("#c4b9a4"), ring, 4, 0.3, 0.24);
  walls(stock, rng, ring, 4.1, top, {
    shape: stock.plaster.dye(wash),
    storey: 3.2,
    every: 2.5,
    size: [1.05, 1.7],
    lit: 0.24,
  });
  band(trim.dye("#cfc4ae"), ring, top - 0.35, 0.5, 0.45);
  const narrow = b.b < 7.5;
  roof.dye(tint);
  let peak = top;
  if (square && narrow) {
    const high = Math.min(6.5, b.b * 1.05);
    ridgeRoof(stock, roof, stock.plaster.dye(wash), b, top + 0.12, high, b.b * 0.7, 0.5);
    peak = top + high;
    const n = Math.max(1, Math.floor(b.a / 3.4));
    roof.dye(tint);
    for (let i = 0; i < n; i++) {
      for (const t of [1, -1])
        dormer(stock, roof, b, ((i + 0.5) / n - 0.5) * b.a * 1.7, t, top + 0.5, b.b * 0.5, rng.int(0, 3) === 0);
    }
  } else {
    // A mansard: a steep belt all around, then a gentle cap.
    const belt = 2.7;
    const deep = Math.min(1.9, b.b * 0.3);
    const up = inset(ring, deep);
    const cap = inset(ring, Math.min(b.b * 0.72, deep + 3.4));
    const eave = inset(ring, -0.4);
    const slope = (low: readonly Flat[], high: readonly Flat[], y0: number, y1: number) => {
      low.forEach((p, i) => {
        const j = (i + 1) % low.length;
        const [q, r, s] = [low[j] as Flat, high[j] as Flat, high[i] as Flat];
        roof.face(
          [
            [p[0], y0, p[1]],
            [q[0], y0, q[1]],
            [r[0], y1, r[1]],
            [s[0], y1, s[1]],
          ],
          [0.82, 0.82, 1.04, 1.04],
        );
      });
    };
    slope(eave, up, top + 0.1, top + belt);
    slope(up, cap, top + belt, top + belt + 1);
    lid(roof, cap, top + belt + 1);
    peak = top + belt + 1;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length] as Flat;
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = Math.floor((long - 2) / 4.2);
      const [dx, dy] = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
      for (let k = 0; k < n; k++) {
        const s = ((k + 0.5) / n) * long;
        const side: Box = { x: p[0] + dx * s + dy * 1.6, y: p[1] + dy * s - dx * 1.6, a: 1, b: 1.6, dx, dy };
        roof.dye(tint);
        dormer(stock, roof, side, 0, 1, top + 0.45, 1.6, rng.int(0, 3) === 0);
      }
    });
  }
  for (let i = 0; i < Math.min(5, 1 + Math.floor(b.a / 6)); i++) {
    const s = between(rng, -0.8, 0.8) * b.a;
    const [x, z] = [b.x + b.dx * s, b.y + b.dy * s];
    if (within(ring, x, z)) chimney(stock, rng, x, z, peak - 1.4, between(rng, 2, 2.9), Math.atan2(-b.dy, b.dx));
  }
  if (proud || (b.a > 7 && rng.int(0, 99) < 34)) {
    const corner = sharpest(ring);
    turret(
      stock,
      roof,
      corner[0],
      corner[1],
      0,
      top + between(rng, 1.6, 3.4),
      between(rng, 1.7, 2.3),
      between(rng, 5, 7.5),
      "#cdc0a8",
    );
  }
  if (proud) portico(stock, ring, Math.min(top - 1, 8.5));
}

/**
 * One narrow town house of a row. `b` runs along the street with its front on the +across side;
 * some turn a stepped gable to the street, the rest a slope with dormers.
 */
function tenement(stock: Stock, rng: Rng, b: Box, height: number) {
  stock.unit([cornersOf(b)], { home: b });
  const top = Math.min(12, Math.max(6.8, height + between(rng, -1.6, 1.2)));
  const wash = pick(rng, washes);
  const roof = rng.int(0, 99) < 62 ? stock.red : stock.slate;
  const tint = pick(rng, roofTints);
  const at = (s: number, t: number): Flat => [b.x + b.dx * s - b.dy * t, b.y + b.dy * s + b.dx * t];
  const [front, back] = [
    [at(-b.a, b.b), at(b.a, b.b)],
    [at(b.a, -b.b), at(-b.a, -b.b)],
  ] as const;
  const blind = { storey: 9, every: 0, size: [1, 1], lit: 0 } as const;
  const shop = {
    shape: stock.stone.dye(pick(rng, ["#cbbfa8", "#b5a894", "#d6cbb5"])),
    storey: 3.7,
    every: 2.7,
    size: [1.5, 2.3],
    lit: 0.6,
  } as const;
  wall(stock, rng, front[0], front[1], 0, 4.1, shop);
  const flat = {
    shape: stock.plaster.dye(wash),
    storey: 3.1,
    every: pick(rng, [2.1, 2.5]),
    size: [1.02, 1.75],
    lit: 0.26,
  } as const;
  wall(stock, rng, front[0], front[1], 4.1, top, flat);
  wall(stock, rng, back[0], back[1], 0, top, { ...flat, every: 3 });
  for (const [p, q] of [
    [front[1], back[0]],
    [back[1], front[0]],
  ] as const) {
    wall(stock, rng, p, q, 0, top, { ...blind, shape: stock.plaster });
  }
  const yaw = Math.atan2(-b.dy, b.dx);
  const ledge = (y: number, high: number, out: number) => {
    const [x, z] = at(0, b.b + out / 2);
    stock.stone.dye("#d2c7b1").box(x, y, z, b.a * 2, high, out, yaw);
  };
  ledge(4, 0.32, 0.22);
  if (top > 10) ledge((top + 4.1) / 2 - 0.1, 0.16, 0.12);
  ledge(top - 0.4, 0.5, 0.42);
  roof.dye(tint);
  if (b.a < 5.6 && rng.int(0, 99) < 42) {
    const high = Math.min(6.4, b.a * 1.3);
    const turned: Box = { x: b.x, y: b.y, a: b.b, b: b.a, dx: -b.dy, dy: b.dx };
    ridgeRoof(stock, roof, stock.plaster.dye(wash), turned, top, high, 0, 0.12);
    // Steps of the gable, with a ball on the top one.
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const y = top + (i / steps) * high;
      const half = b.a * (1 - i / steps);
      const [x, z] = at(0, b.b - 0.1);
      stock.plaster.dye(wash).box(x, y, z, half * 2, high / steps + 0.5, 0.42, yaw);
      stock.stone.dye("#d2c7b1").box(x, y + high / steps + 0.5, z, half * 2 + 0.16, 0.14, 0.6, yaw);
    }
    const [bx, bz] = at(0, b.b - 0.1);
    stock.stone.turned(
      bx,
      top + high + 0.6,
      bz,
      [
        [0.12, 0],
        [0.12, 0.3],
        [0.32, 0.55],
        [0.3, 0.8],
        [0.02, 1.1],
      ],
      8,
    );
    const p = (s: number, y: number): Vec => {
      const [x, z] = at(s, b.b + 0.16);
      return [x, y, z];
    };
    stock.window.picture(p(-0.5, top + 0.7), p(0.5, top + 0.7), p(0.5, top + 2.2), p(-0.5, top + 2.2), [0, 0, 0.5, 1]);
  } else {
    const high = Math.min(5.6, b.b * 0.95);
    ridgeRoof(stock, roof, stock.plaster.dye(wash), b, top + 0.08, high, 0, 0.35);
    const n = Math.max(1, Math.round(b.a / 2.4));
    roof.dye(tint);
    for (let i = 0; i < n; i++)
      dormer(stock, roof, b, ((i + 0.5) / n - 0.5) * b.a * 1.8, 1, top + 0.55, b.b * 0.55, rng.int(0, 3) === 0);
    const [x, z] = at(between(rng, -0.7, 0.7) * b.a, -b.b * 0.3);
    chimney(stock, rng, x, z, top + high * 0.55, high * 0.45 + 1.4, yaw);
  }
  const [x, z] = at(b.a - 0.6, b.b * 0.25 * (rng.int(0, 1) * 2 - 1));
  chimney(stock, rng, x, z, top, 4.4, yaw);
}

/** A whole block under one outline becomes what it is in an old city: rows of narrow houses around a yard. */
function quarter(stock: Stock, rng: Rng, ring: readonly Flat[], height: number, proud: boolean) {
  const turn = (i: number) => {
    const n = ring.length;
    const [a, b, c] = [ring[(i + n - 1) % n], ring[i % n], ring[(i + 1) % n]] as [Flat, Flat, Flat];
    const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
    return (ux * vy - uy * vx) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
  };
  const deep = 10.5;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length] as Flat;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (long < 5) return;
    const [dx, dy] = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
    // Every row takes the corner where it begins and leaves the other one to the next row.
    const bend = turn(i + 1);
    const end = long - (bend < -0.5 ? deep : bend > 0.5 ? -deep * 0.6 : 0);
    const lots = Math.max(1, Math.round(end / between(rng, 8.5, 11.5)));
    if (end < 4) return;
    for (let k = 0; k < lots; k++) {
      const s = ((k + 0.5) / lots) * end;
      const b: Box = {
        x: p[0] + dx * s + dy * (deep / 2),
        y: p[1] + dy * s - dx * (deep / 2),
        a: end / lots / 2,
        b: deep / 2,
        dx,
        dy,
      };
      tenement(stock, rng, b, height);
    }
    if (proud || rng.int(0, 99) < 26) {
      const r = between(rng, 1.7, 2.2);
      const [x, z] = [p[0] + (dx + dy) * r * 0.5, p[1] + (dy - dx) * r * 0.5];
      stock.unit([round(x, z, r)]);
      turret(
        stock,
        rng.int(0, 1) ? stock.slate : stock.red,
        x,
        z,
        0,
        height + between(rng, 1.5, 3),
        r,
        between(rng, 5, 7.5),
        "#cdc0a8",
      );
    }
  });
  if (proud) portico(stock, ring, Math.min(height - 1, 8.5));
}

/** Columns and a pediment before the longest wall. */
function portico(stock: Stock, ring: readonly Flat[], high: number) {
  let [best, at] = [0, 0];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length] as Flat;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (long > best) [best, at] = [long, i];
  });
  if (best < 9) return;
  const [p, q] = [ring[at] as Flat, ring[(at + 1) % ring.length] as Flat];
  const [dx, dy] = [(q[0] - p[0]) / best, (q[1] - p[1]) / best];
  const [ox, oy] = [-dy, dx];
  const wide = Math.min(14, best * 0.5);
  const [mx, mz] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const n = Math.max(4, Math.round(wide / 2.6));
  const marble = stock.stone.dye("#ded5c2");
  const yaw = Math.atan2(ox, oy);
  stock.unit([cornersOf({ x: mx + ox * 1.25, y: mz + oy * 1.25, a: wide / 2, b: 1.4, dx, dy })], { rooms: false });
  marble.box(mx + ox * 1.2, 0, mz + oy * 1.2, wide + 1.2, 0.6, 3.2, yaw);
  for (let i = 0; i < n; i++) {
    const s = ((i + 0.5) / n - 0.5) * wide;
    const [x, z] = [mx + dx * s + ox * 2, mz + dy * s + oy * 2];
    marble.turned(
      x,
      0.6,
      z,
      [
        [0.62, 0],
        [0.62, 0.25],
        [0.46, 0.4],
        [0.4, high - 1.5],
        [0.62, high - 1.15],
        [0.62, high - 0.9],
      ],
      10,
    );
  }
  marble.box(mx + ox * 1.25, high - 0.35, mz + oy * 1.25, wide + 0.9, 1, 2.9, yaw);
  const b: Box = { x: mx + ox * 1.25, y: mz + oy * 1.25, a: 1.6, b: wide / 2 + 0.45, dx: ox, dy: oy };
  ridgeRoof(stock, stock.slate.dye("#ffffff"), stock.stone.dye("#ded5c2"), b, high + 0.65, wide * 0.17, 0, 0.25);
}

function church(stock: Stock, rng: Rng, b: Box, height: number) {
  const top = Math.min(15, Math.max(8, height * 0.75));
  const ring = cornersOf(b);
  // The bell tower stands at the west end.
  const west = b.dx < 0 ? 1 : -1;
  const wide = Math.min(6.4, Math.max(4, b.b * 1.1));
  const [x, z] = [b.x + b.dx * west * (b.a - wide * 0.3), b.y + b.dy * west * (b.a - wide * 0.3)];
  const base = cornersOf({ x, y: z, a: wide / 2, b: wide / 2, dx: b.dx, dy: b.dy });
  stock.unit([ring, base]);
  const pale = "#ddd4c0";
  band(stock.stone.dye("#a2978a"), ring, 0, 1, 0.25);
  walls(stock, rng, ring, 0.4, top, {
    shape: stock.plaster.dye(pale),
    storey: top,
    every: 3.6,
    size: [1.5, top * 0.52],
    lit: 0.5,
  });
  band(stock.stone.dye("#cfc4ae"), ring, top - 0.4, 0.55, 0.4);
  const high = Math.min(9, b.b * 1.25);
  ridgeRoof(stock, stock.slate.dye("#ffffff"), stock.plaster.dye(pale), b, top + 0.1, high, 0, 0.5);
  // Buttresses hold the long walls.
  const n = Math.max(2, Math.floor(b.a / 2.4));
  for (let i = 0; i <= n; i++) {
    const s = (i / n - 0.5) * 2 * b.a;
    for (const t of [-1, 1]) {
      const [x, z] = [b.x + b.dx * s - b.dy * t * (b.b + 0.45), b.y + b.dy * s + b.dx * t * (b.b + 0.45)];
      stock.stone.dye("#b8ad9a").box(x, 0, z, 0.9, top * 0.82, 1.3, Math.atan2(-b.dy, b.dx), 0.72);
    }
  }
  const tall = top + high + 5;
  walls(stock, rng, base, 0, tall, {
    shape: stock.plaster.dye(pale),
    storey: tall / 3,
    every: wide * 0.62,
    size: [1.2, 2.9],
    lit: 0.4,
  });
  for (const y of [tall / 3, (tall * 2) / 3, tall - 0.3]) band(stock.stone.dye("#cfc4ae"), base, y, 0.4, 0.32);
  dome(stock, x, z, tall, wide * 0.42);
  if (b.a > 11) {
    const [cx, cz] = [b.x - b.dx * west * b.a * 0.35, b.y - b.dy * west * b.a * 0.35];
    stock.plaster.dye(pale).turned(
      cx,
      top + high - 1.6,
      cz,
      [
        [2.1, 0],
        [2.1, 3.4],
      ],
      14,
    );
    dome(stock, cx, cz, top + high + 1.7, 1.9);
  }
}

/** The corner of a house that sticks out most: turrets belong there. */
function sharpest(ring: readonly Flat[]): Flat {
  let best = ring[0] as Flat;
  let most = -Infinity;
  const [mx, my] = [0, 1].map((k) => ring.reduce((s, p) => s + (p[k] as number), 0) / ring.length) as [number, number];
  for (const p of ring) {
    const far = Math.hypot(p[0] - mx, p[1] - my);
    if (far > most) [most, best] = [far, p];
  }
  return best;
}

/** Closes a roof from above, cutting ears one by one. */
function lid(shape: Shape, ring: readonly Flat[], y: number): void {
  const left = [...ring];
  const turn = (a: Flat, b: Flat, c: Flat) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let tries = 0;
  while (left.length > 2 && tries++ < 400) {
    let cut = -1;
    for (let i = 0; i < left.length; i++) {
      const a = left[(i + left.length - 1) % left.length] as Flat;
      const b = left[i] as Flat;
      const c = left[(i + 1) % left.length] as Flat;
      if (turn(a, b, c) >= 0) continue;
      const free = left.every(
        (p) => p === a || p === b || p === c || turn(a, b, p) > 0 || turn(b, c, p) > 0 || turn(c, a, p) > 0,
      );
      if (free) {
        cut = i;
        shape.face([
          [a[0], y, a[1]],
          [b[0], y, b[1]],
          [c[0], y, c[1]],
        ]);
        break;
      }
    }
    if (cut < 0) return;
    left.splice(cut, 1);
  }
}

/** The keep: a tall hall between four round towers, and one more tower above everything. */
function keep(stock: Stock, rng: Rng, place: Box) {
  const b: Box = { ...place, a: place.a - 1.9, b: place.b - 1.9 };
  const pale = "#d3c8b2";
  const ring = cornersOf({ ...b, a: b.a - 1.2, b: b.b - 1.2 });
  const hall: Box = { ...b, a: b.a - 1.2, b: b.b - 1.2 };
  stock.unit([ring, ...cornersOf(b).map(([x, y]) => round(x, y, 2.3))], { left: 3.2 });
  feastHall(stock, hall);
  band(stock.stone.dye("#948a7c"), ring, 0, 1.6, 0.5);
  walls(stock, rng, ring, 0.4, 11, {
    shape: stock.stone.dye(pale),
    storey: 5.2,
    every: 3.1,
    size: [1.1, 2.4],
    lit: 0.55,
  });
  band(stock.stone.dye("#bdb29d"), ring, 5.6, 0.35, 0.25);
  // Teeth along the top of the walls.
  band(stock.stone.dye("#bdb29d"), ring, 10.6, 0.6, 0.55);
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length] as Flat;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.floor(long / 1.7);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      stock.stone
        .dye(pale)
        .box(
          p[0] + (q[0] - p[0]) * t,
          11.2,
          p[1] + (q[1] - p[1]) * t,
          0.9,
          1.1,
          0.6,
          Math.atan2(-(q[1] - p[1]), q[0] - p[0]),
        );
    }
  });
  const inner: Box = { ...hall, a: hall.a - 1.3, b: hall.b - 1.3 };
  walls(stock, rng, cornersOf(inner), 11, 13.4, {
    shape: stock.timber.dye("#d8c49c"),
    storey: 2.4,
    every: 2.4,
    size: [0.8, 1.1],
    lit: 0.6,
  });
  ridgeRoof(
    stock,
    stock.slate.dye("#ffffff"),
    stock.timber.dye("#d8c49c"),
    inner,
    13.4,
    inner.b * 1.15,
    inner.b * 0.6,
    0.7,
  );
  cornersOf(b).forEach((p, i) => {
    turret(stock, stock.slate, p[0], p[1], 0, 14 + (i % 2) * 2.2, 2.3, 7.5, pale);
  });
  turret(stock, stock.slate, b.x + b.dx * 1.4, b.y + b.dy * 1.4, 10, 24, 2.1, 9, pale);
}

function build(stock: Stock, building: Building, size: number, seed: number) {
  const points = footprint(building.outline, size);
  if (points.length < 3 || -areaOf(points) < 8) return;
  const rng = createRng(seed);
  const b = boxAround(points);
  const height = building.height / 10;
  if (building.kind === "castle") keep(stock, rng, b);
  else if (building.kind === "church" && b.b > 2.5) church(stock, rng, b, height);
  else if (building.kind === "tower") {
    stock.unit([round(b.x, b.y, Math.max(2.2, b.b))]);
    turret(stock, stock.slate, b.x, b.y, 0, Math.min(26, Math.max(12, height)), Math.max(2.2, b.b), 9, "#c9bda6");
  } else if (building.kind === "house" && simple(points, b) && b.b < 8 && height < 7.5) house(stock, rng, b, height);
  else if (b.b > 12.5) quarter(stock, rng, points, Math.min(10.5, Math.max(7.5, height)), building.kind === "civic");
  else if (building.kind === "large" && simple(points, b) && b.b < 9 && b.a < 11 && height > 6)
    tenement(stock, rng, b, height);
  else palace(stock, rng, points, b, height, building.kind === "civic");
}

/** Wooden bridges with rails. */
function bridge(stock: Stock, line: readonly number[], width: number, size: number) {
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, ay, bx, by] = line.slice(i, i + 4).map((v) => (v - size / 2) / 100) as [number, number, number, number];
    const long = Math.hypot(bx - ax, by - ay) + 3;
    const yaw = Math.atan2(-(by - ay), bx - ax);
    const [mx, mz] = [(ax + bx) / 2, (ay + by) / 2];
    const w = width / 100;
    stock.planks.dye("#a08a70").box(mx, -0.2, mz, long, 0.42, w, yaw);
    const [ox, oz] = [Math.sin(yaw), Math.cos(yaw)];
    const [dx, dz] = [Math.cos(yaw), -Math.sin(yaw)];
    const posts = Math.max(2, Math.round(long / 2.2));
    for (const s of [-1, 1]) {
      const [rx, rz] = [mx + ox * s * (w / 2 - 0.15), mz + oz * s * (w / 2 - 0.15)];
      stock.planks.dye("#7d6248").box(rx, 1.05, rz, long, 0.14, 0.2, yaw).box(rx, 0.62, rz, long, 0.1, 0.12, yaw);
      for (let k = 0; k <= posts; k++) {
        const t = (k / posts - 0.5) * (long - 0.3);
        stock.planks.box(rx + dx * t, -0.4, rz + dz * t, 0.2, 1.65, 0.2, yaw);
      }
    }
  }
}

export interface Town {
  group: Group;
  triangles: number;
  /** Opens the houses that hide somebody from the eye. */
  cutaway: Cutaway;
  dispose(): void;
}

const materials: ReadonlyArray<[PartOf<Stock>, SurfaceName | null, number]> = [
  // Shape, picture, metres one picture covers.
  ["plaster", "wall-plaster-old", 4.5],
  ["timber", "wall-timber-frame", 2.9],
  ["stone", "stone-blocks", 3.6],
  ["red", "roof-tiles-red", 3.4],
  ["slate", "roof-slate-blue", 3.4],
  ["planks", "planks", 1.8],
  ["window", null, 1],
  ["metal", null, 1],
];

/** Turns faces into meshes. Used by the city and by the castle. `windows` is how brightly the lit ones shine. */
export async function finish(stock: Stock, windows = 0.85): Promise<Town> {
  const group = new Group();
  const made: Material[] = [];
  const pictures: Texture[] = [];
  const cutaway = new Cutaway(stock.houses());
  let triangles = 0;
  for (const [part, name, metres] of materials) {
    const shape = stock[part];
    if (shape.triangles === 0) continue;
    triangles += shape.triangles;
    const geometry = shape.build();
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    if (name) {
      material.map = await surface(name);
      const uv = geometry.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / metres, uv.getY(i) / metres);
      // The same picture gives the relief: light joints between tiles and stones are high enough.
      material.bumpMap = material.map;
      material.bumpScale = part === "plaster" ? 0.6 : 1.6;
      if (part === "slate") material.roughness = 0.62;
    } else if (part === "window") {
      const { face, light } = windowPictures();
      pictures.push(face, light);
      material.map = face;
      material.emissiveMap = light;
      material.emissive = new Color("#ffb868");
      material.emissiveIntensity = windows;
      material.roughness = 0.35;
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
    } else {
      material.metalness = 0.85;
      material.roughness = 0.42;
    }
    material.onBeforeCompile = cutHouses(cutaway.cuts);
    material.alphaToCoverage = true;
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = part !== "window";
    mesh.receiveShadow = true;
    group.add(mesh);
    made.push(material);
  }
  return {
    group,
    triangles,
    cutaway,
    dispose() {
      cutaway.dispose();
      for (const child of group.children) (child as Mesh).geometry.dispose();
      for (const m of made) m.dispose();
      for (const t of pictures) t.dispose();
      group.removeFromParent();
    },
  };
}

/** The houses and bridges of a field: real places and sizes, fairy-tale looks. */
export function createTown(
  map: FieldMap,
  { plain = false, windows }: { plain?: boolean; windows?: number } = {},
): Promise<Town> {
  const stock = new Stock(plain);
  map.buildings.forEach((b, i) => {
    build(stock, b, map.size, 1000 + i * 17);
  });
  stock.common();
  for (const b of map.bridges) bridge(stock, b.line, b.width, map.size);
  return finish(stock, windows);
}

export { type Box, band, chimney, cornersOf, dome, dormer, inset, ridgeRoof, Stock, turret, type WallStyle, walls };
