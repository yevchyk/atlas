import type { Rng } from "@atlas/shared";
import type { Shape, Vec } from "../battle3d/shape";
import { type Box, band, cornersOf, ridgeRoof, walls } from "../battle3d/town";
import type { Stuff } from "./paints";
import type { Style } from "./plan";

/**
 * Pieces every building of the town is put together from. A building stands around 0, 0 and looks south (+z);
 * metres everywhere.
 */

export const rect = (x: number, z: number, a: number, b: number): Box => ({ x, y: z, a, b, dx: 1, dy: 0 });
/** The same with the long side running north to south. */
export const across = (x: number, z: number, a: number, b: number): Box => ({ x, y: z, a, b, dx: 0, dy: 1 });

const TAU = Math.PI * 2;
const wood = "#8a7156";
const darkWood = "#6b543f";
const stoneTone = "#a89d8b";

/** A vertical picture of a window or a glass pane on a wall. `yaw` is where it looks. */
export function pane(s: Stuff, x: number, y: number, z: number, yaw: number, w: number, h: number, lit = false): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const p = (k: number, up: number): Vec => [x + cos * k + sin * 0.04, y + up, z - sin * k + cos * 0.04];
  s.window.picture(p(-w / 2, 0), p(w / 2, 0), p(w / 2, h), p(-w / 2, h), [lit ? 0.5 : 0, 0, lit ? 1 : 0.5, 1]);
}

export function door(s: Stuff, x: number, z: number, yaw: number, w = 1.2, h = 2.2, y = 0): void {
  s.planks.dye("#6a4a32").box(x, y, z, w, h, 0.18, yaw);
  s.planks.dye("#4c3627");
  s.planks.box(x, y + h, z, w + 0.36, 0.22, 0.3, yaw);
  for (const k of [-1, 1]) {
    s.planks.box(x + Math.cos(yaw) * k * (w / 2 + 0.09), y, z - Math.sin(yaw) * k * (w / 2 + 0.09), 0.18, h, 0.28, yaw);
  }
  s.metal
    .dye("#6f675a")
    .box(
      x + Math.cos(yaw) * w * 0.3 + Math.sin(yaw) * 0.12,
      y + h * 0.48,
      z - Math.sin(yaw) * w * 0.3 + Math.cos(yaw) * 0.12,
      0.1,
      0.22,
      0.08,
      yaw,
    );
}

export function post(s: Stuff, x: number, z: number, y0: number, y1: number, w = 0.3, color = wood): void {
  s.logs.dye(color).rod([x, y0, z], [x, y1, z], w / 2, (w / 2) * 0.92, 7);
}

/** A post on a stone with braces under the beam: porches, sheds, market halls. */
export function pillar(
  s: Stuff,
  x: number,
  z: number,
  y0: number,
  y1: number,
  w = 0.36,
  braces: "x" | "z" | null = "x",
): void {
  s.stone.dye(stoneTone).box(x, y0 - 0.3, z, w * 2.1, 0.85, w * 2.1, 0, 0.8);
  s.logs.dye(wood).rod([x, y0 + 0.4, z], [x, y1, z], w / 2, w / 2, 7);
  if (!braces) return;
  for (const k of [-1, 1]) {
    const to: Vec = braces === "x" ? [x + k * 0.95, y1 - 0.1, z] : [x, y1 - 0.1, z + k * 0.95];
    s.logs.rod([x, y1 - 1.05, z], to, w * 0.26, w * 0.26, 5);
  }
}

/** A box of logs laid one on another, the ends crossed at the corners. */
export function logBox(s: Stuff, b: Box, y0: number, y1: number, color = "#9a7c5c", r = 0.19): void {
  const [cx, cz] = [b.x, b.y];
  const at = (u: number, v: number, y: number): Vec => [cx + b.dx * u - b.dy * v, y, cz + b.dy * u + b.dx * v];
  const n = Math.max(1, Math.round((y1 - y0) / (r * 1.78)));
  const step = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const y = y0 + step * (i + 0.5);
    const tone = 0.86 + ((i * 7) % 5) * 0.05;
    s.logs.dye(color, tone);
    for (const k of [-1, 1]) {
      s.logs.rod(at(-b.a - 0.42, k * b.b, y), at(b.a + 0.42, k * b.b, y), r * 1.06, r, 6);
      s.logs.rod(at(k * b.a, -b.b - 0.42, y + step / 2), at(k * b.a, b.b + 0.42, y + step / 2), r, r * 1.06, 6);
    }
  }
}

/** Plastered walls with windows on a stone foot. */
export function plastered(
  s: Stuff,
  rng: Rng,
  b: Box,
  y0: number,
  y1: number,
  wash: string,
  o: { every?: number; lit?: number; size?: readonly [number, number]; shape?: Shape; storey?: number } = {},
): void {
  walls(s, rng, cornersOf(b), y0, y1, {
    shape: (o.shape ?? s.plaster).dye(wash),
    storey: o.storey ?? 3,
    every: o.every ?? 2.8,
    size: o.size ?? [0.95, 1.15],
    lit: o.lit ?? 0.5,
  });
}

export function foot(s: Stuff, b: Box, high: number, out = 0.16, color = stoneTone): void {
  band(s.stone.dye(color), cornersOf(b), 0, high, out);
}

/** A ring of a rounded rectangle, as `loft` wants it. */
function softRect(b: Box, a: number, d: number, y: number, round: number): Vec[] {
  const out: Vec[] = [];
  const r = Math.min(round, a * 0.98, d * 0.98);
  for (const [sx, sz, from] of [
    [1, 1, 0],
    [1, -1, 1],
    [-1, -1, 2],
    [-1, 1, 3],
  ] as const) {
    for (let i = 0; i <= 3; i++) {
      const g = ((from + i / 3) * Math.PI) / 2;
      const [u, v] = [sx * (a - r) + Math.sin(g) * r, sz * (d - r) + Math.cos(g) * r];
      out.push([b.x + b.dx * u - b.dy * v, y, b.y + b.dy * u + b.dx * v]);
    }
  }
  return out;
}

/** A thick roof of straw: rounded edges, a soft hump, bundles tied along the ridge. */
export function thatched(s: Stuff, b: Box, y: number, high: number, eave = 0.85, tone = "#d8c49c"): void {
  const ridge = Math.max(0.4, b.a - b.b * 0.72);
  const at = (t: number, lift = 0) => {
    // From the eaves (0) to the ridge (1), a little bulging.
    const a = b.a + eave + (ridge - b.a - eave) * t;
    const d = (b.b + eave) * (1 - t) + 0.16 * t;
    return softRect(
      b,
      a,
      d,
      y -
        ((eave * high) / b.b) * 0.72 +
        (high + ((eave * high) / b.b) * 0.72) * t +
        Math.sin(t * Math.PI) * high * 0.09 +
        lift,
      0.9 * (1 - t) + 0.12,
    );
  };
  const low = at(0);
  const under = softRect(b, b.a + eave * 0.35, b.b + eave * 0.35, (low[0] as Vec)[1] - 0.02, 0.4);
  s.thatch.dye(tone);
  s.thatch.loft(
    [under, low, at(0.02, 0.34), at(0.22, 0.3), at(0.45, 0.28), at(0.7, 0.24), at(0.9, 0.18), at(1, 0.12)],
    true,
    [0.45, 0.62, 0.92, 1, 1, 1.02, 1.05, 1.1],
  );
  // Rolls on the ridge.
  const n = Math.max(2, Math.round(ridge / 0.75));
  for (let i = 0; i <= n; i++) {
    const u = (i / n - 0.5) * 2 * ridge;
    const top = y + high + 0.2;
    const p = (v: number, h: number): Vec => [b.x + b.dx * u - b.dy * v, h, b.y + b.dy * u + b.dx * v];
    s.logs.dye("#8e7a5a").rod(p(-0.75, top - 0.62), p(0.2, top + 0.34), 0.06, 0.05, 4);
    s.logs.rod(p(0.75, top - 0.62), p(-0.2, top + 0.34), 0.06, 0.05, 4);
  }
  s.thatch
    .dye("#c4ac7e")
    .rod(
      [b.x - b.dx * (ridge + 0.3), y + high + 0.08, b.y - b.dy * (ridge + 0.3)],
      [b.x + b.dx * (ridge + 0.3), y + high + 0.08, b.y + b.dy * (ridge + 0.3)],
      0.24,
      0.24,
      7,
    );
}

const roofTone: Record<Style["roof"], string> = {
  thatch: "#d8c49c",
  shingle: "#cbb79c",
  slate: "#ffffff",
  rust: "#e8d8c8",
};

/** The roof of a land over a rectangle. */
export function roofed(
  s: Stuff,
  style: Style,
  b: Box,
  y: number,
  high: number,
  o: { hip?: number; eave?: number; gable?: string; as?: Style["roof"] } = {},
): void {
  const kind = o.as ?? style.roof;
  if (kind === "thatch") {
    thatched(s, b, y, high, o.eave ?? 0.85);
    return;
  }
  const roof = kind === "shingle" ? s.shingle : kind === "slate" ? s.slate : s.rust;
  const gable = kind === "rust" ? s.rust.dye("#c8b8a4") : s.logs.dye(o.gable ?? "#8f7455");
  roof.dye(roofTone[kind]);
  ridgeRoof(s, roof, gable, b, y, high, o.hip ?? 0, o.eave ?? 0.7);
}

/** A lean-to roof over a door on two posts. */
export function porch(
  s: Stuff,
  x: number,
  z: number,
  w: number,
  d: number,
  y: number,
  roof: Shape,
  tone = "#cbb79c",
): void {
  for (const k of [-1, 1]) pillar(s, x + (k * w) / 2, z + d, 0, y, 0.28, "x");
  s.logs.dye(wood).rod([x - w / 2 - 0.4, y, z + d], [x + w / 2 + 0.4, y, z + d], 0.14, 0.14, 6);
  const [l, r] = [x - w / 2 - 0.5, x + w / 2 + 0.5];
  const [back, front] = [y + 1.05, y + 0.02];
  roof.dye(tone).face([
    [l, front, z + d + 0.55],
    [r, front, z + d + 0.55],
    [r, back, z],
    [l, back, z],
  ]);
  s.planks.dye("#5a4736").face([
    [l, back - 0.14, z],
    [r, back - 0.14, z],
    [r, front - 0.14, z + d + 0.55],
    [l, front - 0.14, z + d + 0.55],
  ]);
  for (const [e, turn] of [
    [l, 1],
    [r, -1],
  ] as const) {
    const f: Vec[] = [
      [e, back - 0.14, z],
      [e, front - 0.14, z + d + 0.55],
      [e, front, z + d + 0.55],
      [e, back, z],
    ];
    s.planks.dye(darkWood).face(turn > 0 ? f : f.reverse());
  }
  s.planks.dye(darkWood).face([
    [l, front - 0.14, z + d + 0.55],
    [r, front - 0.14, z + d + 0.55],
    [r, front, z + d + 0.55],
    [l, front, z + d + 0.55],
  ]);
}

export function steps(s: Stuff, x: number, z: number, w: number, n: number, rise = 0.18, run = 0.36, yaw = 0): void {
  for (let i = 0; i < n; i++) {
    const out = (n - i - 0.5) * run;
    s.stone.dye("#b5aa98").box(x + Math.sin(yaw) * out, 0, z + Math.cos(yaw) * out, w, rise * (i + 1), run + 0.04, yaw);
  }
}

export function lantern(s: Stuff, x: number, y: number, z: number, big = 1): void {
  s.metal
    .dye("#4c4439")
    .box(x, y + 0.3, z, 0.26, 0.08, 0.26)
    .box(x, y - 0.05, z, 0.22, 0.05, 0.22);
  s.glow.dye("#ffb45c").box(x, y, z, 0.17, 0.3, 0.17);
  s.extras.lamps.push({ at: [x, y + 0.15, z], big });
}

/** A lantern on a post of its own. */
export function streetLamp(s: Stuff, x: number, z: number, y = 0): void {
  s.logs
    .dye(darkWood)
    .rod([x, y - 0.2, z], [x, y + 2.9, z], 0.1, 0.07, 6)
    .rod([x, y + 2.8, z], [x + 0.6, y + 2.9, z], 0.05, 0.05, 5);
  lantern(s, x + 0.55, y + 2.4, z, 1.2);
}

export function barrel(s: Stuff, x: number, z: number, y = 0, r = 0.38, h = 0.95): void {
  s.planks.dye("#a07b52").turned(
    x,
    y,
    z,
    [
      [r * 0.82, 0],
      [r, h * 0.5],
      [r * 0.82, h],
      [r * 0.7, h],
      [0.01, h * 0.96],
    ],
    9,
  );
  s.metal
    .dye("#57524a")
    .turned(
      x,
      y,
      z,
      [
        [r * 0.93, h * 0.2],
        [r * 0.99, h * 0.3],
      ],
      9,
    )
    .turned(
      x,
      y,
      z,
      [
        [r * 0.99, h * 0.7],
        [r * 0.93, h * 0.8],
      ],
      9,
    );
}

export function crate(s: Stuff, x: number, z: number, y = 0, w = 0.9, yaw = 0): void {
  s.planks.dye("#a98a63").box(x, y, z, w, w * 0.86, w, yaw);
  s.planks
    .dye("#6f573f")
    .box(x, y + w * 0.84, z, w * 1.06, w * 0.08, w * 1.06, yaw)
    .box(x, y, z, w * 1.06, w * 0.08, w * 1.06, yaw);
}

export function sack(s: Stuff, x: number, z: number, y = 0, big = 1, tone = "#c9b48a"): void {
  s.cloth.dye(tone).turned(
    x,
    y,
    z,
    [
      [0.24 * big, 0],
      [0.34 * big, 0.12 * big],
      [0.33 * big, 0.45 * big],
      [0.17 * big, 0.68 * big],
      [0.08 * big, 0.72 * big],
      [0.13 * big, 0.84 * big],
      [0.01, 0.84 * big],
    ],
    8,
  );
}

export function hay(s: Stuff, x: number, z: number, r = 1.7, h = 2.9): void {
  s.thatch.dye("#e0c582").turned(
    x,
    -0.1,
    z,
    [
      [r * 0.9, 0],
      [r, h * 0.28],
      [r * 0.86, h * 0.62],
      [r * 0.42, h * 0.9],
      [0.05, h],
    ],
    11,
  );
  s.logs.dye(darkWood).rod([x, h * 0.8, z], [x + 0.06, h + 0.7, z], 0.05, 0.04, 5);
}

/** A round shield, spear racks and other things on a wall. */
export function shield(
  s: Stuff,
  x: number,
  y: number,
  z: number,
  yaw: number,
  color: string,
  edge: string,
  r = 0.42,
  long = 1,
): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const ring = (k: number, out: number): Vec[] =>
    Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * TAU;
      const [u, v] = [
        Math.sin(a) * r * k,
        Math.cos(a) * r * k * long - (Math.cos(a) < 0 ? r * k * (long - 1) * 0.6 : 0),
      ];
      return [x + cos * u + sin * out, y + v, z - sin * u + cos * out];
    });
  s.cloth.dye(edge).face([...ring(1, 0.06)].reverse());
  s.cloth.dye(color).face([...ring(0.84, 0.09)].reverse());
  s.metal.dye("#b9ad94").face([...ring(0.22, 0.13)].reverse());
}

/** Woven fence between two points. */
export function wattle(
  s: Stuff,
  from: readonly [number, number],
  to: readonly [number, number],
  high = 0.95,
  y = 0,
): void {
  const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
  const long = Math.hypot(dx, dz);
  const n = Math.max(1, Math.round(long / 1.1));
  const yaw = Math.atan2(-dz, dx);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    s.logs
      .dye("#7b6248")
      .rod(
        [from[0] + dx * t, y - 0.3, from[1] + dz * t],
        [from[0] + dx * t, y + high + 0.18 + (i % 3) * 0.05, from[1] + dz * t],
        0.06,
        0.045,
        5,
      );
  }
  s.planks.dye("#8c7557").box((from[0] + to[0]) / 2, y - 0.1, (from[1] + to[1]) / 2, long, high, 0.12, yaw);
}

/** A pole fence for horses. */
export function rails(s: Stuff, points: ReadonlyArray<readonly [number, number]>, high = 1.15): void {
  points.forEach((p, i) => {
    s.logs.dye(wood).rod([p[0], -0.3, p[1]], [p[0], high + 0.12, p[1]], 0.1, 0.08, 6);
    const q = points[i + 1];
    if (!q) return;
    for (const h of [0.55, high])
      s.logs.dye("#9a8062").rod([p[0], h * high, p[1]], [q[0], h * high, q[1]], 0.06, 0.06, 5);
  });
}

/** Cloth stretched over a stall, in two colours. */
export function awning(
  s: Stuff,
  x: number,
  z: number,
  w: number,
  d: number,
  y: number,
  colors: readonly [string, string],
  yaw = 0,
): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const at = (u: number, h: number, v: number): Vec => [x + cos * u + sin * v, h, z - sin * u + cos * v];
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    s.logs
      .dye(wood)
      .rod(at((u * w) / 2, -0.2, (v * d) / 2), at((u * w) / 2, y + (v < 0 ? 0.55 : 0), (v * d) / 2), 0.07, 0.06, 5);
  }
  const n = Math.max(3, Math.round(w / 0.55));
  for (let i = 0; i < n; i++) {
    const [u0, u1] = [(i / n - 0.5) * (w + 0.4), ((i + 1) / n - 0.5) * (w + 0.4)];
    s.cloth.dye(colors[i % 2] as string);
    const sag = y + 0.1;
    s.cloth.face([at(u0, y, d / 2 + 0.3), at(u1, y, d / 2 + 0.3), at(u1, sag + 0.18, 0), at(u0, sag + 0.18, 0)]);
    s.cloth.face([
      at(u0, sag + 0.18, 0),
      at(u1, sag + 0.18, 0),
      at(u1, y + 0.62, -d / 2 - 0.2),
      at(u0, y + 0.62, -d / 2 - 0.2),
    ]);
    s.cloth.face([
      at(u0, y - 0.3, d / 2 + 0.3),
      at((u0 + u1) / 2, y - 0.42, d / 2 + 0.3),
      at(u1, y - 0.3, d / 2 + 0.3),
      at(u1, y, d / 2 + 0.3),
      at(u0, y, d / 2 + 0.3),
    ]);
  }
}

/** A table with goods. */
export function stall(s: Stuff, rng: Rng, x: number, z: number, w: number, yaw = 0, y = 0): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  s.planks.dye("#9c7f5d").box(x, y + 0.72, z, w, 0.09, 1.05, yaw);
  s.planks.dye("#7c654d").box(x, y, z, w * 0.94, 0.72, 0.85, yaw);
  const goods = ["#c04a2e", "#d9a23a", "#8a9a3e", "#d8c59a", "#7e3340", "#5f7fa0"];
  const n = Math.round(w / 0.42);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * w * 0.92;
    for (const v of [-0.26, 0.24]) {
      const [px, pz] = [x + cos * u + sin * v, z - sin * u + cos * v];
      const h = 0.1 + rng.next() * 0.2;
      s.cloth.dye(goods[rng.int(0, goods.length - 1)] as string).turned(
        px,
        y + 0.8,
        pz,
        [
          [0.16, 0],
          [0.18, h * 0.6],
          [0.02, h],
        ],
        6,
      );
    }
  }
}

export function flagpole(s: Stuff, x: number, z: number, high: number, style: Style, y = 0, big = 1): void {
  s.logs.dye("#7a6048").rod([x, y - 0.3, z], [x, y + high, z], 0.1, 0.055, 6);
  s.metal.dye(style.metal).turned(
    x,
    y + high,
    z,
    [
      [0.06, 0],
      [0.13, 0.12],
      [0.01, 0.42],
    ],
    6,
  );
  s.extras.flags.push({ at: [x, y + high, z], high, color: style.cloth, edge: style.metal, big });
}

/** An iron basket with fire. */
export function brazier(s: Stuff, x: number, z: number, y = 0, big = 1): void {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    s.metal
      .dye("#3d3833")
      .rod(
        [x + Math.cos(a) * 0.32 * big, y, z + Math.sin(a) * 0.32 * big],
        [x + Math.cos(a) * 0.2 * big, y + 1.05 * big, z + Math.sin(a) * 0.2 * big],
        0.03,
        0.03,
        4,
      );
  }
  s.metal.dye("#3d3833").turned(
    x,
    y + 0.9 * big,
    z,
    [
      [0.18 * big, 0],
      [0.36 * big, 0.3 * big],
      [0.38 * big, 0.36 * big],
    ],
    8,
  );
  s.glow.dye("#ff7a2a").turned(
    x,
    y + 1.12 * big,
    z,
    [
      [0.33 * big, 0],
      [0.2 * big, 0.12 * big],
      [0.01, 0.16 * big],
    ],
    8,
  );
  s.extras.fires.push({ at: [x, y + 1.25 * big, z], big });
  s.extras.lamps.push({ at: [x, y + 1.5 * big, z], big: 1.8 * big });
}

/** A battlemented top of a round or square tower. */
export function teeth(
  s: Stuff,
  x: number,
  z: number,
  y: number,
  r: number,
  n: number,
  color: string,
  square = false,
): void {
  s.stone.dye(color);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    let [px, pz] = [Math.sin(a) * r, Math.cos(a) * r];
    if (square) {
      const k = r / Math.max(Math.abs(px), Math.abs(pz), 1e-6);
      [px, pz] = [px * k, pz * k];
    }
    s.stone.box(x + px, y, z + pz, 0.62, 0.85, 0.46, square ? (Math.abs(px) > Math.abs(pz) ? Math.PI / 2 : 0) : a);
  }
}

/** A square tower of stone with windows and a pointed roof. */
export function squareTower(
  s: Stuff,
  rng: Rng,
  x: number,
  z: number,
  half: number,
  y0: number,
  y1: number,
  o: { stone?: string; roof: Shape; roofTone?: string; cone: number; tip?: string; every?: number; shape?: Shape },
): void {
  const b = rect(x, z, half, half);
  const color = o.stone ?? "#cfc4ae";
  plastered(s, rng, b, y0, y1, color, {
    shape: o.shape ?? s.stone,
    every: o.every ?? half * 1.1,
    size: [0.7, 1.4],
    lit: 0.6,
    storey: 3.6,
  });
  band(s.stone.dye("#bdb29d"), cornersOf(b), y1 - 0.4, 0.5, 0.35);
  const r = (half + 0.55) * Math.SQRT2;
  o.roof.dye(o.roofTone ?? "#ffffff");
  const ring = (k: number, y: number): Vec[] =>
    [0, 1, 2, 3].map((i) => {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      return [x + Math.sin(a) * r * k, y, z + Math.cos(a) * r * k];
    });
  const [low, mid] = [ring(1, y1 - 0.1), ring(0.62, y1 + o.cone * 0.3)];
  const top: Vec = [x, y1 + o.cone, z];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    o.roof.face([low[i] as Vec, low[j] as Vec, mid[j] as Vec, mid[i] as Vec], [0.84, 0.84, 1, 1]);
    o.roof.face([mid[i] as Vec, mid[j] as Vec, top]);
  }
  s.planks.dye("#5a4736").face([...low].reverse());
  spike(s, x, y1 + o.cone - 0.12, z, o.tip ?? "#cda04a");
}

/** A gilded tip. */
export function spike(s: Stuff, x: number, y: number, z: number, color: string, big = 1): void {
  s.metal.dye(color).turned(
    x,
    y,
    z,
    [
      [0.05 * big, 0],
      [0.05 * big, 0.4 * big],
      [0.2 * big, 0.62 * big],
      [0.05 * big, 0.85 * big],
      [0.01, 1.6 * big],
    ],
    7,
  );
}

/** An eight-sided storey with windows: towers of old wooden churches. */
export function octagon(
  s: Stuff,
  x: number,
  z: number,
  r: number,
  y0: number,
  y1: number,
  shape: Shape,
  color: string,
  windows = true,
): void {
  const p = (i: number, y: number): Vec => {
    const a = ((i + 0.5) / 8) * TAU;
    return [x + Math.sin(a) * r, y, z + Math.cos(a) * r];
  };
  shape.dye(color);
  for (let i = 0; i < 8; i++) shape.face([p(i, y0), p(i + 1, y0), p(i + 1, y1), p(i, y1)], [0.88, 0.88, 1, 1]);
  if (!windows) return;
  const h = Math.min(1.7, (y1 - y0) * 0.62);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 1) / 8) * TAU;
    const d = r * Math.cos(Math.PI / 8);
    pane(
      s,
      x + Math.sin(a) * d,
      y0 + (y1 - y0 - h) * 0.55,
      z + Math.cos(a) * d,
      a,
      Math.min(0.9, r * 0.5),
      h,
      i % 3 !== 0,
    );
  }
}

/** The pear-shaped dome of a Cossack church: a skirt, a waist, a belly and a lantern above. */
export function pear(
  s: Stuff,
  x: number,
  z: number,
  y: number,
  r: number,
  metal: string,
  gold: string,
  sides = 16,
): number {
  s.metal.dye(metal).turned(
    x,
    y,
    z,
    [
      [r * 1.28, -0.12],
      [r * 1.24, 0.1],
      [r * 0.98, r * 0.34],
      [r * 0.92, r * 0.52],
      [r * 1.06, r * 0.86],
      [r * 1.05, r * 1.2],
      [r * 0.82, r * 1.62],
      [r * 0.46, r * 1.94],
      [r * 0.34, r * 2.12],
    ],
    sides,
  );
  s.metal.dye(gold).turned(
    x,
    y + r * 2.1,
    z,
    [
      [r * 0.34, 0],
      [r * 0.34, r * 0.5],
      [r * 0.44, r * 0.54],
      [r * 0.36, r * 0.78],
      [r * 0.12, r * 1.05],
      [0.05, r * 1.4],
      [0.05, r * 1.5],
      [0.18, r * 1.5 + 0.2],
      [0.04, r * 1.5 + 0.42],
      [0.02, r * 1.5 + 1.1],
    ],
    10,
  );
  return y + r * 3.6 + 1.1;
}

/** A patch of leaves or beds lying on the ground. */
export function bed(s: Stuff, x: number, z: number, w: number, d: number, colors: readonly string[], y = 0): void {
  s.planks.dye("#6b5138").box(x, y - 0.1, z, w + 0.2, 0.28, d + 0.2);
  const n = Math.max(1, Math.round(w / 0.6));
  for (let i = 0; i < n; i++) {
    s.leaves.dye(colors[i % colors.length] as string);
    const u = x + ((i + 0.5) / n - 0.5) * w;
    for (const k of [-0.16, 0.16]) {
      s.leaves.face([
        [u - 0.3, y + 0.14, z + d / 2 + k],
        [u + 0.3, y + 0.14, z + d / 2 + k],
        [u + 0.3 - k, y + 0.62, z + k],
        [u - 0.3 - k, y + 0.62, z + k],
      ]);
      s.leaves.face([
        [u + 0.3, y + 0.14, z - d / 2 + k],
        [u - 0.3, y + 0.14, z - d / 2 + k],
        [u - 0.3 + k, y + 0.62, z + k],
        [u + 0.3 + k, y + 0.62, z + k],
      ]);
    }
  }
}

/** Bags of sand one on another along a line. */
export function sandbags(
  s: Stuff,
  from: readonly [number, number],
  to: readonly [number, number],
  rows: number,
  y = 0,
): void {
  const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
  const long = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dz, dx);
  const n = Math.max(1, Math.round(long / 0.75));
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < n - (r % 2); i++) {
      const t = (i + 0.5 + (r % 2) * 0.5) / n;
      s.cloth.dye(["#9b9274", "#8c8468", "#a59b7c"][(i + r) % 3] as string);
      s.cloth.box(
        from[0] + dx * t,
        y + r * 0.27,
        from[1] + dz * t,
        0.72,
        0.29,
        0.42,
        yaw + ((i * 7 + r) % 3) * 0.05,
        0.84,
      );
    }
  }
}
