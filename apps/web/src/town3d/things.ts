import { createRng } from "@atlas/shared";
import type { Shape, Vec } from "../battle3d/shape";
import { Stuff } from "./paints";
import type { Style } from "./plan";
import type { Board } from "./writing";

/**
 * Things of the green, content/castle/decor.json: each stands around 0, 0, looks south (+z) and is a little bigger
 * than in life, to be seen from over the wall.
 */

/** A part that moves by itself. */
export interface Limb {
  stuff: Stuff;
  /** The joint it turns around. */
  at: Vec;
  /** `time` runs all the time, `since` is seconds after the last touch. */
  pose: (time: number, since: number) => { turn?: Vec; move?: Vec };
}

export interface Thing {
  body: Stuff;
  limbs: Limb[];
  /** Metres. */
  tall: number;
  /** Where its front looks when it stands on the left side of the path. */
  yaw: number;
  /** Boards on its limbs that wait for the names of places. */
  boards?: readonly Board[];
  /** Something rises from here all the time. */
  steam?: Vec;
  bees?: boolean;
}

const TAU = Math.PI * 2;
const dark = "#6f5d4a";
const wood = "#8f7b62";
/** 0..1..0 in `long` seconds after a touch. */
const once = (since: number, long: number) => (since < long ? Math.sin((since / long) * Math.PI) : 0);
const fading = (since: number, fast: number, fade: number) =>
  since > 9 ? 0 : Math.sin(since * fast) * Math.exp(-since * fade);

type Ring = readonly [at: number, wide: number, deep: number, shift?: number];
/** A body standing upright: height, half width, half depth, how far forward. */
function upright(shape: Shape, rings: readonly Ring[], sides = 14, x = 0, y = 0): void {
  shape.loft(
    rings.map(([h, w, d, z = 0]) =>
      Array.from({ length: sides }, (_, i): Vec => {
        const a = (i / sides) * TAU;
        return [x + Math.sin(a) * w, y + h, z + Math.cos(a) * d];
      }),
    ),
    true,
  );
}
/** A body lying along z: place, half width, half height, height of the middle; from the back to the front. */
function lying(shape: Shape, rings: readonly Ring[], sides = 12): void {
  shape.loft(
    rings.map(([z, w, h, y = 0]) =>
      Array.from({ length: sides }, (_, i): Vec => {
        const a = (i / sides) * TAU;
        return [Math.sin(a) * w, y - Math.cos(a) * h, z];
      }),
    ),
    true,
  );
}
export function ball(shape: Shape, x: number, y: number, z: number, r: number, sides = 9): void {
  const rings = Array.from({ length: 6 }, (_, i): readonly [number, number] => {
    const a = (i / 5 - 0.5) * Math.PI;
    return [Math.max(0.0001, Math.cos(a) * r), Math.sin(a) * r];
  });
  shape.turned(x, y, z, rings, sides);
}
/** A board from its upper face, counter-clockwise as seen from outside. */
export function board(shape: Shape, top: readonly Vec[], down: Vec): void {
  const low = top.map(([x, y, z]): Vec => [x + down[0], y + down[1], z + down[2]]);
  shape.face(top).face([...low].reverse());
  top.forEach((p, i) => {
    const j = (i + 1) % top.length;
    shape.face([low[i] as Vec, low[j] as Vec, top[j] as Vec, p]);
  });
}

/** A painted flower, as on old chests; `at` turns the plane of the wall into the place in the yard. */
function flower(s: Stuff, at: (u: number, y: number) => Vec, r: number, petal: string): void {
  const p = (a: number, far: number): Vec => at(Math.cos(a) * far * r, Math.sin(a) * far * r);
  s.cloth.dye("#4f7a35");
  for (const a of [-0.35, Math.PI + 0.35, -1.1, -2.04])
    s.cloth.face([p(a, 0.5), p(a - 0.24, 1.05), p(a, 1.5), p(a + 0.24, 1.05)]);
  s.cloth.dye(petal);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 2;
    s.cloth.face([p(a, 0.2), p(a - 0.42, 0.66), p(a - 0.2, 1), p(a + 0.2, 1), p(a + 0.42, 0.66)]);
  }
  s.cloth.dye("#e8b84a").face(Array.from({ length: 7 }, (_, i) => p((i / 7) * TAU, 0.3)));
}

/** Three beehives with roofs, painted by the whole street. */
function hives(): Thing {
  const s = new Stuff();
  const one = (x: number, z: number, yaw: number, paint: string, petal: string, big: number) => {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const at = (u: number, y: number, v: number): Vec => [
      x + (cos * u + sin * v) * big,
      y * big,
      z + (-sin * u + cos * v) * big,
    ];
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      s.logs.dye(dark).rod(at(u * 0.4, -0.2, v * 0.34), at(u * 0.4, 0.42, v * 0.34), 0.075 * big, 0.06 * big, 5);
    }
    s.planks.dye(paint).box(x, 0.36 * big, z, 1.02 * big, 1.02 * big, 0.88 * big, yaw);
    s.planks.dye("#5a4633").box(x, 0.32 * big, z, 1.1 * big, 0.1 * big, 0.96 * big, yaw);
    for (const k of [-1, 1]) {
      const v = 0.44 * k;
      const gable = [at(-0.51 * k, 1.38, v), at(0.51 * k, 1.38, v), at(0, 1.86, v)];
      s.planks.dye(paint, 0.94).face(gable);
      const top = [at(0.72 * k, 1.2, 0.68), at(0.72 * k, 1.2, -0.68), at(0, 1.98, -0.68), at(0, 1.98, 0.68)];
      board(s.shingle.dye("#cbb79c"), k > 0 ? top : top.reverse(), [0, -0.09 * big, 0]);
    }
    s.logs.dye("#7b6248").rod(at(0, 1.99, 0.74), at(0, 1.99, -0.74), 0.06 * big, 0.06 * big, 6);
    // The door of the bees, with a porch.
    s.cloth
      .dye("#1d1612")
      .face([at(-0.24, 0.58, 0.452), at(0.24, 0.58, 0.452), at(0.24, 0.68, 0.452), at(-0.24, 0.68, 0.452)]);
    board(
      s.planks.dye("#8c6b48"),
      [at(-0.32, 0.55, 0.62), at(0.32, 0.55, 0.62), at(0.32, 0.56, 0.44), at(-0.32, 0.56, 0.44)],
      [0, -0.05, 0],
    );
    flower(s, (u, y) => at(u, 1.05 + y, 0.455), 0.25, petal);
  };
  one(-0.95, -0.55, 0.3, "#d8a93c", "#b8322a", 1);
  one(0.95, -0.45, -0.3, "#4f7f9c", "#c9412f", 1.02);
  one(0.02, 0.72, 0.03, "#e9e0c9", "#c22f28", 0.94);
  return { body: s, limbs: [], tall: 2.3, yaw: 0.16, bees: true };
}

/** A wolf's skull on a forked stick, stones around its foot. */
function skull(): Thing {
  const s = new Stuff();
  const rng = createRng(61);
  for (let i = 0; i < 9; i++) {
    const [a, far] = [(i / 9) * TAU, i < 6 ? 0.62 : 0.26];
    const big = 0.34 + rng.next() * 0.22;
    s.stone
      .dye(["#a89d8b", "#8f8779", "#bdb29d"][i % 3] as string)
      .box(Math.sin(a) * far, i < 6 ? -0.08 : 0.16, Math.cos(a) * far, big, big * 0.72, big * 0.9, a * 1.7, 0.72);
  }
  s.logs
    .dye("#7b6248")
    .rod([0.05, -0.2, 0], [0, 1.5, 0], 0.11, 0.085, 7)
    .rod([0, 1.42, 0], [-0.2, 2.05, -0.05], 0.07, 0.05, 6)
    .rod([0, 1.42, 0], [0.2, 2, -0.05], 0.07, 0.05, 6);
  for (let i = 0; i < 3; i++)
    s.cloth.dye("#8f2f28").rod([-0.12, 1.36 + i * 0.05, 0], [0.12, 1.39 + i * 0.05, 0], 0.11, 0.11, 7);
  // Feathers and a string of teeth hang from the fork.
  for (const [x, long] of [
    [-0.18, 0.62],
    [-0.09, 0.46],
  ] as const) {
    s.cloth.dye("#2c2724").face([
      [x - 0.05, 1.46 - long * 0.3, 0.13],
      [x, 1.46 - long, 0.13],
      [x + 0.06, 1.46 - long * 0.3, 0.13],
      [x, 1.44, 0.12],
    ]);
  }

  const h = new Stuff();
  const bone = "#e2d6bb";
  lying(h.plaster.dye(bone), [
    [-0.62, 0.05, 0.06, 0.06],
    [-0.55, 0.22, 0.22, 0.05],
    [-0.36, 0.36, 0.33, 0.06],
    [-0.1, 0.38, 0.33, 0.05],
    [0.12, 0.34, 0.26, 0.02],
    [0.3, 0.22, 0.2, -0.05],
    [0.62, 0.165, 0.155, -0.11],
    [0.92, 0.15, 0.13, -0.13],
    [1.02, 0.09, 0.08, -0.13],
  ]);
  for (const k of [-1, 1]) {
    // Cheekbones, sockets with an ember inside, teeth.
    h.plaster
      .dye(bone, 0.9)
      .rod([k * 0.34, -0.12, -0.3], [k * 0.42, -0.14, 0.02], 0.07, 0.07, 6)
      .rod([k * 0.42, -0.14, 0.02], [k * 0.2, -0.13, 0.36], 0.07, 0.06, 6);
    ball(h.cloth.dye("#171210"), k * 0.255, 0.075, 0.13, 0.135);
    ball(h.glow.dye("#ff7a3a"), k * 0.33, 0.085, 0.215, 0.042, 6);
    for (let i = 0; i < 5; i++) {
      const z = 0.38 + i * 0.12;
      const long = i === 4 ? 0.27 : 0.1;
      h.plaster
        .dye("#f4ecd8")
        .rod([k * (0.15 - i * 0.008), -0.2, z], [k * (0.13 - i * 0.006), -0.23 - long, z + 0.03], 0.034, 0.006, 5);
    }
  }
  ball(h.cloth.dye("#1d1612"), 0, -0.09, 0.985, 0.075, 7);
  return {
    body: s,
    // It lifts its nose to the moon.
    limbs: [{ stuff: h, at: [0, 2.12, 0], pose: (_, since) => ({ turn: [-0.62 * once(since, 2.4), 0, 0] }) }],
    tall: 2.6,
    yaw: 0.5,
  };
}

/** The black banner of a horde, torn, with a hole from an arrow. */
function banner(): Thing {
  const s = new Stuff();
  s.logs.dye("#4a3b30").rod([0, -0.3, -0.06], [0, 4.7, -0.06], 0.1, 0.07, 7);
  s.plaster.dye("#ddd0b4").rod([0, 4.62, -0.06], [0, 5.12, -0.06], 0.08, 0.012, 6);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    s.stone
      .dye(i % 2 ? "#8f8779" : "#a89d8b")
      .box(Math.sin(a) * 0.34, -0.08, Math.cos(a) * 0.34 - 0.06, 0.32, 0.26, 0.3, a, 0.75);
  }
  const c = new Stuff();
  c.logs.dye("#4a3b30").rod([-1.12, 0, 0], [1.12, 0.04, 0], 0.065, 0.055, 6);
  for (const k of [-1, 1]) c.plaster.dye("#ddd0b4").rod([k * 1.1, 0.02, 0], [k * 1.34, 0.12, 0], 0.075, 0.01, 6);
  const [wide, rows] = [8, 9];
  // How far down every strip reaches: the wind has been at it.
  const ends = [8.2, 7.1, 8.9, 6.4, 7.6, 8.7, 6.9, 8.1, 7.3];
  const at = (i: number, j: number): Vec => {
    const down = Math.min(j, ends[i] as number) / rows;
    const u = (i / wide - 0.5) * 1.92;
    return [u * (1 - down * 0.06), -0.04 - down * 2.75, 0.05 + Math.sin(i * 1.15 + down * 3.4) * 0.09 * (0.35 + down)];
  };
  for (let i = 0; i < wide; i++) {
    for (let j = 0; j < rows; j++) {
      if ((i === 5 && j === 3) || (i === 4 && j === 3)) continue;
      if (j >= Math.min(ends[i] as number, ends[i + 1] as number) + 0.6) continue;
      c.cloth
        .dye("#2b2730", 0.9 + ((i * 5 + j * 3) % 4) * 0.09)
        .face([at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j)]);
    }
  }
  // Three strokes of a claw in old red.
  c.cloth.dye("#8a2c26");
  for (const k of [0, 1, 2]) {
    const [x, y] = [-0.62 + k * 0.24, -0.5 - k * 0.06];
    const p = (dx: number, dy: number): Vec => {
      const u = x + dx;
      const down = -(y + dy + 0.04) / 2.75;
      return [u, y + dy, 0.075 + Math.sin((u / 1.92 + 0.5) * wide * 1.15 + down * 3.4) * 0.09 * (0.35 + down)];
    };
    for (let i = 0; i < 4; i++) {
      const [a, b] = [i * 0.24, (i + 1) * 0.24];
      const w = (t: number) => 0.055 * Math.sin(((t + 0.12) / 1.2) * Math.PI) + 0.004;
      c.cloth.face([p(b * 0.3 - w(b), -b), p(b * 0.3 + w(b), -b), p(a * 0.3 + w(a), -a), p(a * 0.3 - w(a), -a)]);
    }
  }
  return {
    body: s,
    limbs: [
      {
        stuff: c,
        at: [0, 4.28, 0.06],
        pose: (time, since) => ({
          turn: [0.05 * Math.sin(time * 1.3) + 0.03 + fading(since, 7, 1) * 0.4, 0.05 * Math.sin(time * 0.7), 0],
        }),
      },
    ],
    tall: 5.1,
    yaw: 0.28,
  };
}

function wheel(s: Stuff, y: number, z: number, r: number): void {
  const n = 16;
  const rim = (i: number, k: number): Vec => [Math.sin((i / n) * TAU) * r * k, y + Math.cos((i / n) * TAU) * r * k, z];
  for (let i = 0; i < n; i++) {
    s.logs.dye("#6d5440").rod(rim(i, 0.92), rim(i + 1, 0.92), 0.075, 0.075, 5);
    s.metal.dye("#5a544c").rod(rim(i, 1.02), rim(i + 1, 1.02), 0.045, 0.045, 4);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    s.logs.dye("#7d624a").rod([0, y, z], [Math.sin(a) * r * 0.9, y + Math.cos(a) * r * 0.9, z], 0.05, 0.042, 5);
  }
  s.logs.dye("#5c4636").rod([0, y, z - 0.15], [0, y, z + 0.15], 0.15, 0.15, 9);
}

/** An old cannon on wheels, its mouth to the right. */
function cannon(): Thing {
  const g = new Stuff();
  const lift = 0.2;
  const axis = (t: number): Vec => [Math.cos(lift) * t + 0.06, 1.2 + Math.sin(lift) * t, 0];
  const iron = (from: number, to: number, r0: number, r1 = r0, color = "#6a635a") =>
    g.metal.dye(color).rod(axis(from), axis(to), r0, r1, 14);
  iron(-1.2, -1.06, 0.07, 0.07);
  ball(g.metal.dye("#6a635a"), ...axis(-1.26), 0.12);
  iron(-1.06, -0.96, 0.16, 0.31);
  iron(-0.96, -0.2, 0.32, 0.285);
  iron(-0.98, -0.86, 0.35, 0.35, "#8b7a55");
  iron(-0.26, -0.14, 0.32, 0.32, "#8b7a55");
  iron(-0.2, 0.66, 0.27, 0.235);
  iron(0.6, 0.7, 0.27, 0.27, "#8b7a55");
  iron(0.66, 1.62, 0.225, 0.19);
  iron(1.62, 1.84, 0.2, 0.27);
  iron(1.84, 1.9, 0.27, 0.25, "#8b7a55");
  g.cloth.dye("#0e0c0b").rod(axis(1.88), axis(1.905), 0.15, 0.15, 12);
  for (const k of [-1, 1]) {
    g.logs
      .dye("#7a5c42")
      .rod([-1.95, 0.16, k * 0.27], [-0.5, 0.76, k * 0.34], 0.15, 0.17, 4)
      .rod([-0.5, 0.76, k * 0.34], [0.62, 1.02, k * 0.34], 0.2, 0.19, 4);
    g.metal.dye("#5a544c").rod([-0.02, 1.2, k * 0.24], [-0.02, 1.2, k * 0.46], 0.09, 0.09, 8);
    wheel(g, 0.84, k * 0.72, 0.82);
  }
  for (const [x, y] of [
    [-1.6, 0.3],
    [-0.75, 0.66],
    [0.4, 0.92],
  ] as const)
    g.logs.dye("#6b5039").rod([x, y, -0.34], [x, y, 0.34], 0.1, 0.1, 5);
  g.logs.dye("#6b5039").rod([0, 0.84, -0.8], [0, 0.84, 0.8], 0.09, 0.09, 7);

  const s = new Stuff();
  for (const [x, y, z] of [
    [1.2, 0.17, 1.24],
    [1.55, 0.17, 1.22],
    [1.38, 0.17, 1.52],
    [1.37, 0.44, 1.33],
  ] as const)
    ball(s.metal.dye("#4c4742"), x, y, z, 0.18);
  return {
    body: s,
    // Back from the shot, and slowly to its place again.
    limbs: [
      {
        stuff: g,
        at: [0, 0, 0],
        pose: (_, since) => {
          const kick = since < 0.07 ? since / 0.07 : Math.exp(-(since - 0.07) * 1.9);
          return { move: [-0.55 * kick, 0, 0], turn: [0, 0, 0.07 * (since < 1 ? kick : 0)] };
        },
      },
    ],
    tall: 2,
    yaw: 0.3,
  };
}

/** A staff with a gilded ball and horse tails: where it stands, the council gathers. */
function bunchuk(style: Style): Thing {
  const s = new Stuff();
  s.logs.dye("#6b4a35").rod([0, -0.3, 0], [0, 4.5, 0], 0.09, 0.075, 8);
  // A ribbon runs up the staff.
  for (let i = 0; i < 22; i++) {
    const p = (k: number): Vec => [Math.sin(k * 0.9) * 0.085, 0.5 + k * 0.13, Math.cos(k * 0.9) * 0.085];
    s.cloth.dye(style.cloth, 1.25).rod(p(i), p(i + 1), 0.032, 0.032, 4);
  }
  ball(s.metal.dye("#e0b04e"), 0, 4.74, 0, 0.27, 14);
  s.metal
    .dye("#c08f38")
    .turned(0, 4.44, 0, [
      [0.1, -0.1],
      [0.2, -0.04],
      [0.2, 0.04],
      [0.1, 0.1],
    ])
    .turned(0, 5, 0, [
      [0.07, -0.02],
      [0.03, 0.14],
      [0.075, 0.24],
      [0.004, 0.56],
    ]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    s.stone
      .dye(i % 2 ? "#a89d8b" : "#8f8779")
      .box(Math.sin(a) * 0.36, -0.08, Math.cos(a) * 0.36, 0.36, 0.3, 0.32, a, 0.75);
  }
  const rng = createRng(47);
  const tail = (turn: number, color: string, long: number): Limb => {
    const t = new Stuff();
    const [dx, dz] = [Math.sin(turn), Math.cos(turn)];
    const way = (h: number) => 0.13 + Math.sin(h * 1.6) * 0.2 + h * 0.05;
    // Locks of hair: together at the ring, apart in the middle, thin at the end.
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * TAU;
      const [spread, reach, wave] = [0.6 + rng.next() * 0.7, long * (0.72 + rng.next() * 0.28), rng.next() * TAU];
      const at = (k: number): Vec => {
        const h = (k / 6) * reach;
        const wide = (0.055 + Math.sin(Math.min(1, k / 4.6) * Math.PI * 0.62) * 0.13) * spread;
        const curl = Math.sin(h * 3 + wave) * 0.035 * (k / 6);
        const out = way(h);
        return [dx * out + Math.sin(a) * wide + curl, -h, dz * out + Math.cos(a) * wide - curl];
      };
      const thick = [0.05, 0.062, 0.066, 0.06, 0.05, 0.034, 0.006];
      t.cloth.dye(color, 0.8 + rng.next() * 0.5);
      for (let k = 0; k < 6; k++) t.cloth.rod(at(k), at(k + 1), thick[k] as number, thick[k + 1] as number, 4);
    }
    t.metal.dye("#c9993f").turned(dx * way(0.1), -0.2, dz * way(0.1), [
      [0.1, 0],
      [0.13, 0.08],
      [0.1, 0.17],
    ]);
    return {
      stuff: t,
      at: [0, 4.36, 0],
      pose: (time, since) => {
        const sway = 0.07 * Math.sin(time * 1.5 + turn * 2) + 0.05 + fading(since, 6, 0.9) * 0.45;
        return { turn: [dz * -sway, 0, dx * sway] };
      },
    };
  };
  return {
    body: s,
    limbs: [tail(-1.1, "#231f1e", 2.5), tail(0.15, "#a3352b", 2.75), tail(1.3, "#e6dcc6", 2.45)],
    tall: 5.4,
    yaw: 0.1,
  };
}

/** A wheel on a pole, a nest on the wheel and a stork that is at home. */
function stork(): Thing {
  const s = new Stuff();
  const rng = createRng(17);
  const top = 3.1;
  s.logs.dye("#7d6a55").rod([0, -0.3, 0], [0, top, 0], 0.17, 0.13, 8);
  for (const k of [-1, 1]) s.logs.dye(wood).rod([k * 0.75, -0.2, 0.1], [0, 1.15, 0], 0.09, 0.07, 6);
  const flat = (a: number, r: number, y = top): Vec => [Math.sin(a) * r, y, Math.cos(a) * r];
  for (let i = 0; i < 16; i++)
    s.logs.dye("#6d5440").rod(flat((i / 16) * TAU, 1.02), flat(((i + 1) / 16) * TAU, 1.02), 0.08, 0.08, 5);
  for (let i = 0; i < 8; i++) s.logs.dye("#7d624a").rod([0, top, 0], flat((i / 8) * TAU, 1.02), 0.055, 0.05, 5);
  s.thatch.dye("#8f7a58").turned(
    0,
    top + 0.02,
    0,
    [
      [0.7, 0],
      [1.02, 0.18],
      [1.08, 0.42],
      [0.86, 0.5],
      [0.5, 0.36],
      [0.01, 0.32],
    ],
    13,
  );
  for (let i = 0; i < 58; i++) {
    const [a, r, y] = [rng.next() * TAU, 0.86 + rng.next() * 0.2, top + 0.08 + rng.next() * 0.42];
    const [turn, long] = [a + Math.PI / 2 + (rng.next() - 0.5) * 0.9, 0.34 + rng.next() * 0.4];
    const [dx, dy, dz] = [Math.sin(turn) * long, (rng.next() - 0.5) * 0.22, Math.cos(turn) * long];
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    s.logs
      .dye(["#6b5740", "#8d7a5c", "#55452f"][i % 3] as string)
      .rod([x - dx, y - dy, z - dz], [x + dx, y + dy, z + dz], 0.026, 0.014, 4);
  }
  // The bird: legs, a white body, black at the tail.
  const nest = top + 0.36;
  for (const k of [-0.09, 0.09]) s.cloth.dye("#c9402b").rod([k, nest, 0.02], [k, nest + 0.72, 0], 0.03, 0.036, 5);
  const back = nest + 0.92;
  lying(s.cloth.dye("#f3eee2"), [
    [-0.42, 0.05, 0.05, back - 0.1],
    [-0.28, 0.17, 0.17, back - 0.06],
    [-0.02, 0.23, 0.25, back],
    [0.22, 0.18, 0.2, back + 0.08],
    [0.36, 0.08, 0.1, back + 0.16],
  ]);
  s.cloth.dye("#1d1b1e");
  lying(
    s.cloth,
    [
      [-0.74, 0.03, 0.02, back - 0.2],
      [-0.56, 0.13, 0.07, back - 0.15],
      [-0.3, 0.16, 0.1, back - 0.06],
      [-0.26, 0.02, 0.02, back - 0.06],
    ],
    8,
  );

  const n = new Stuff();
  n.cloth
    .dye("#f3eee2")
    .rod([0, 0, 0], [0, 0.3, 0.12], 0.085, 0.062, 8)
    .rod([0, 0.28, 0.115], [0, 0.6, 0.1], 0.062, 0.055, 8);
  ball(n.cloth, 0, 0.66, 0.13, 0.105, 10);
  n.cloth.dye("#d2452c").rod([0, 0.665, 0.2], [0, 0.62, 0.78], 0.048, 0.008, 6);
  n.cloth.dye("#c23c26").rod([0, 0.63, 0.2], [0, 0.605, 0.74], 0.04, 0.008, 5);
  for (const k of [-1, 1]) ball(n.cloth.dye("#15110f"), k * 0.085, 0.685, 0.185, 0.022, 5);

  const wing = (k: 1 | -1): Limb => {
    const w = new Stuff();
    const p = (z: number, y: number, x: number): Vec => [k * x, y, z];
    const white = [p(0.2, 0.06, 0.03), p(-0.22, 0.1, 0.05), p(-0.26, -0.2, 0.11), p(0.12, -0.2, 0.09)];
    const black = [p(-0.2, 0.1, 0.055), p(-0.62, -0.02, 0.05), p(-0.7, -0.14, 0.07), p(-0.24, -0.21, 0.115)];
    w.cloth.dye("#ebe5d8").face(k > 0 ? white : [...white].reverse());
    w.cloth.dye("#1d1b1e").face(k > 0 ? black : [...black].reverse());
    return {
      stuff: w,
      at: [k * 0.17, back + 0.08, 0],
      pose: (_, since) => ({
        turn: [0, 0, k * (since < 1.6 ? 1.1 + 0.5 * Math.sin(since * 15) : 0) * (since < 1.6 ? once(since, 1.6) : 0)],
      }),
    };
  };
  return {
    body: s,
    limbs: [
      {
        stuff: n,
        at: [0, back + 0.14, 0.28],
        // Looks around; when touched it throws the head on the back and clatters.
        pose: (time, since) => {
          const tossed = Math.min(1, once(since, 2.2) * 2.4);
          return {
            turn: [
              -1.75 * tossed + (tossed > 0.9 ? 0.09 * Math.sin(since * 46) : 0) + 0.05 * Math.sin(time * 0.8),
              (1 - tossed) * 0.75 * Math.sin(time * 0.31) * Math.sin(time * 0.17 + 1),
              0,
            ],
          };
        },
      },
      wing(1),
      wing(-1),
    ],
    tall: 5,
    yaw: 0.7,
  };
}

/** A stone woman of the steppe with a cup in her hands. */
function baba(): Thing {
  const s = new Stuff();
  s.stone.dye("#9d9484").box(0, -0.12, 0, 1.75, 0.42, 1.3, 0.1, 0.9);
  const rock = "#93a0ad";
  const g = new Stuff();
  upright(
    g.plaster.dye(rock, 0.92),
    [
      [0.2, 0.62, 0.42],
      [0.55, 0.66, 0.47],
      [1.05, 0.64, 0.47, 0.02],
      [1.5, 0.57, 0.43, 0.02],
      [1.95, 0.6, 0.4],
      [2.18, 0.57, 0.33],
      [2.34, 0.3, 0.25],
      [2.42, 0.22, 0.22, 0.02],
    ],
    18,
  );
  // The hem of a coat and a belt.
  for (const [y, w, d] of [
    [0.56, 0.68, 0.49],
    [1.42, 0.6, 0.46],
  ] as const)
    upright(
      g.plaster.dye(rock, 0.78),
      [
        [y, w, d, 0.01],
        [y + 0.09, w + 0.02, d + 0.02, 0.01],
        [y + 0.13, w - 0.03, d - 0.03, 0.01],
      ],
      18,
    );
  // A broad quiet face under a pointed hat.
  upright(
    g.plaster.dye(rock, 1.04),
    [
      [2.36, 0.22, 0.22, 0.03],
      [2.5, 0.31, 0.28, 0.04],
      [2.74, 0.34, 0.3, 0.03],
      [2.94, 0.3, 0.28, 0.01],
    ],
    16,
  );
  upright(
    g.plaster.dye(rock, 0.86),
    [
      [2.86, 0.37, 0.34],
      [2.94, 0.385, 0.355],
      [3.08, 0.32, 0.3],
      [3.3, 0.18, 0.17],
      [3.46, 0.05, 0.05],
    ],
    16,
  );
  g.plaster.dye(rock, 1.1).box(0, 2.6, 0.325, 0.085, 0.21, 0.09, 0, 0.6);
  g.plaster.dye(rock, 0.95).rod([-0.17, 2.835, 0.3], [0.17, 2.835, 0.3], 0.036, 0.036, 6);
  for (const k of [-1, 1]) {
    ball(g.plaster.dye("#626a70"), k * 0.125, 2.735, 0.285, 0.046, 8);
    // Braids and arms that meet at the cup.
    g.plaster
      .dye(rock, 0.84)
      .rod([k * 0.31, 2.72, 0.05], [k * 0.36, 2.2, 0.2], 0.07, 0.06, 7)
      .dye(rock, 1.02)
      .rod([k * 0.55, 2.1, 0.06], [k * 0.63, 1.62, 0.2], 0.13, 0.115, 9)
      .rod([k * 0.63, 1.63, 0.2], [k * 0.15, 1.52, 0.51], 0.115, 0.09, 9);
    ball(g.plaster, k * 0.63, 1.63, 0.2, 0.118);
  }
  g.plaster.dye("#626a70").box(0, 2.505, 0.325, 0.15, 0.026, 0.02);
  g.plaster.dye(rock, 1.1).turned(
    0,
    1.42,
    0.55,
    [
      [0.12, 0],
      [0.17, 0.12],
      [0.18, 0.26],
      [0.145, 0.26],
      [0.01, 0.2],
    ],
    10,
  );
  for (let i = 0; i < 9; i++) {
    const a = (i / 8 - 0.5) * 1.9;
    ball(g.plaster.dye(rock, 1.08), Math.sin(a) * 0.33, 2.18 - Math.cos(a) * 0.1, 0.16 + Math.cos(a) * 0.2, 0.045, 6);
  }
  // Moss where the rain comes from.
  const rng = createRng(23);
  for (let i = 0; i < 16; i++) {
    const a = 1.5 + rng.next() * 2.4;
    const [y, r] = [0.28 + rng.next() * 0.5, 0.16 + rng.next() * 0.16];
    const [x, z] = [Math.sin(a) * 0.68, Math.cos(a) * 0.49];
    g.leaves.dye(["#7f8f3e", "#6b7f38", "#94a04c"][i % 3] as string).face(
      Array.from({ length: 6 }, (_, k): Vec => {
        const b = (k / 6) * TAU;
        return [
          x + Math.sin(a) * 0.03 + Math.cos(a) * Math.cos(b) * r,
          y + Math.sin(b) * r,
          z + Math.cos(a) * 0.03 - Math.sin(a) * Math.cos(b) * r,
        ];
      }),
    );
  }
  return {
    body: s,
    limbs: [
      {
        stuff: g,
        at: [0, 0, 0],
        pose: (_, since) => ({ turn: [0.13 * once(since, 1.8), 0, fading(since, 42, 5) * 0.012] }),
      },
    ],
    tall: 3.4,
    yaw: 0.24,
  };
}

/** A pot on three legs that boils without a fire. */
function cauldron(): Thing {
  const s = new Stuff();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.2;
    s.logs
      .dye(i % 2 ? "#4a3a2e" : "#5f4936")
      .rod(
        [Math.sin(a) * 0.95, 0.06, Math.cos(a) * 0.95],
        [Math.sin(a) * 0.12, 0.24, Math.cos(a) * 0.12],
        0.1,
        0.075,
        6,
      );
  }
  const p = new Stuff();
  const iron = "#4a4548";
  const pot: ReadonlyArray<readonly [number, number]> = [
    [0.3, 0.42],
    [0.68, 0.52],
    [0.96, 0.8],
    [1.04, 1.14],
    [0.94, 1.46],
    [0.8, 1.62],
    [0.82, 1.7],
    [0.95, 1.78],
    [0.95, 1.86],
    [0.8, 1.86],
    [0.76, 1.68],
  ];
  p.metal.dye(iron).turned(0, 0, 0, pot, 20);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    p.metal
      .dye("#3d393b")
      .rod(
        [Math.sin(a) * 0.88, -0.06, Math.cos(a) * 0.88],
        [Math.sin(a) * 0.7, 0.72, Math.cos(a) * 0.7],
        0.075,
        0.12,
        7,
      );
  }
  for (const k of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const q = (j: number): Vec => [k * (0.98 + Math.sin((j / 6) * Math.PI) * 0.3), 1.66 - (j / 6) * 0.5, 0];
      p.metal.dye("#5c5658").rod(q(i), q(i + 1), 0.055, 0.055, 6);
    }
  }
  // Painted by somebody who was not afraid.
  for (const [a, y, r, color] of [
    [0, 1.12, 0.25, "#c4372b"],
    [0.68, 1.06, 0.2, "#d9912f"],
    [-0.68, 1.06, 0.2, "#d9912f"],
    [1.35, 1.12, 0.22, "#c4372b"],
    [-1.35, 1.12, 0.22, "#c4372b"],
  ] as const) {
    flower(
      p,
      (u, v) => {
        const h = y + v;
        const out = 1.075 - Math.abs(h - 1.14) ** 2 * 0.62;
        return [Math.sin(a + u / 1.05) * out, h, Math.cos(a + u / 1.05) * out];
      },
      r,
      color,
    );
  }
  const brew = Array.from(
    { length: 16 },
    (_, i): Vec => [Math.sin((i / 16) * TAU) * 0.78, 1.72, Math.cos((i / 16) * TAU) * 0.78],
  );
  p.glow.dye("#5fd646").face(brew);
  for (const [x, z, r] of [
    [0.25, 0.2, 0.15],
    [-0.3, 0.05, 0.19],
    [0.05, -0.35, 0.13],
    [-0.1, 0.42, 0.1],
  ] as const)
    ball(p.glow.dye("#a5f07a"), x, 1.7, z, r, 8);
  return {
    body: s,
    limbs: [
      {
        stuff: p,
        at: [0, 0, 0],
        pose: (_, since) => ({ turn: [0, 0, fading(since, 17, 1.6) * 0.05], move: [0, 0.05 * once(since, 0.5), 0] }),
      },
    ],
    tall: 2.4,
    yaw: 0.12,
    steam: [0, 1.9, 0],
  };
}

/** The star that carollers carry from house to house, with bells and ribbons. */
function star(): Thing {
  const s = new Stuff();
  s.logs.dye("#8a6a48").rod([0, -0.3, -0.14], [0, 3.35, -0.14], 0.09, 0.075, 7);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    s.stone
      .dye(i % 2 ? "#a89d8b" : "#8f8779")
      .box(Math.sin(a) * 0.34, -0.08, Math.cos(a) * 0.34 - 0.14, 0.34, 0.28, 0.3, a, 0.75);
  }
  const ribbons = new Stuff();
  ["#c4372b", "#e2b23f", "#3f76a8", "#e9e0c9", "#4f8a46", "#c4372b", "#e2b23f"].forEach((color, i) => {
    const x = (i - 3) * 0.085;
    const long = 1.45 + ((i * 5) % 4) * 0.16;
    ribbons.cloth.dye(color);
    for (let k = 0; k < 6; k++) {
      const q = (j: number, side: number): Vec => {
        const t = j / 6;
        return [x * (1 + t * 3.4) + side * 0.045, -t * long, 0.06 + Math.sin(t * 5 + i) * 0.06];
      };
      ribbons.cloth.face([q(k + 1, -1), q(k + 1, 1), q(k, 1), q(k, -1)]);
    }
  });
  const g = new Stuff();
  const point = (a: number, r: number, z: number): Vec => [Math.sin(a) * r, Math.cos(a) * r, z];
  const rays = 8;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU;
    const half = TAU / rays / 2;
    const long = i % 2 ? 1.02 : 1.28;
    const [tip, l, r] = [point(a, long, 0), point(a - half, 0.5, 0), point(a + half, 0.5, 0)];
    // Every ray is a small roof, painted light on one side.
    for (const front of [1, -1]) {
      const ridge: Vec = [0, 0, 0.17 * front];
      const faces: ReadonlyArray<[string, Vec[]]> = [
        ["#c62f28", [ridge, tip, l]],
        ["#a82420", [ridge, r, tip]],
      ];
      for (const [color, f] of faces) g.cloth.dye(color, 1.15).face(front > 0 ? f : f.reverse());
      const bar = (k: number, from: number, to: number): Vec[] => [
        point(a - 0.05 * k, from, 0.14 * front),
        point(a, to, 0.06 * front),
        point(a + 0.05 * k, from, 0.14 * front),
      ];
      g.cloth.dye("#f0dfae").face(front > 0 ? bar(3, 0.5, long * 0.86).reverse() : bar(3, 0.5, long * 0.86));
    }
    ball(g.metal.dye("#e0b04e"), ...point(a, long, 0), 0.055, 7);
  }
  for (const front of [1, -1]) {
    const disc = (r: number, z: number) =>
      Array.from({ length: 16 }, (_, i) => point(-front * (i / 16) * TAU, r, z * front));
    g.cloth.dye("#e9c25a").face(disc(0.4, 0.185));
    g.glow.dye("#ffdf9a").face(disc(0.3, 0.2));
    for (let i = 0; i < 8; i++) {
      const p = (a: number, r: number) => point(-front * a, r, 0.21 * front);
      const a = (i / 8) * TAU;
      g.cloth.dye("#c62f28").face([p(a, 0.05), p(a - 0.3, 0.17), p(a, 0.27), p(a + 0.3, 0.17)].reverse());
    }
  }
  const up = 3.55;
  s.extras.lamps.push({ at: [0, up, -0.2], big: 0.75 });
  return {
    body: s,
    limbs: [
      {
        stuff: g,
        at: [0, up, 0.1],
        pose: (time, since) => ({
          turn: [0, 0, 0.16 * Math.sin(time * 0.6) - (since < 3 ? TAU * 2 * (1 - (1 - since / 3) ** 3) : 0)],
        }),
      },
      {
        stuff: ribbons,
        at: [0, up - 0.42, 0.02],
        pose: (time, since) => ({
          turn: [0.05 * Math.sin(time * 1.4), 0, 0.09 * Math.sin(time * 1.1) + fading(since, 6, 0.8) * 0.4],
        }),
      },
    ],
    tall: 4.9,
    yaw: 0.2,
  };
}

/** Arrows on a post. Where they point to is written on them, for those who have been there. */
function waymark(style: Style): Thing {
  const s = new Stuff();
  s.logs.dye(wood).rod([0, -0.3, 0], [0.04, 3.2, 0], 0.13, 0.1, 9);
  s.shingle.dye("#cbb79c").turned(
    0.04,
    3.12,
    0,
    [
      [0.44, 0],
      [0.02, 0.36],
    ],
    8,
  );
  for (const [a, r, h] of [
    [0.4, 0.34, 0.3],
    [1.7, 0.36, 0.22],
    [2.9, 0.33, 0.34],
    [4.1, 0.37, 0.24],
    [5.3, 0.35, 0.28],
  ] as const)
    s.stone.dye("#b5aa97").box(Math.sin(a) * r, -0.1, Math.cos(a) * r, 0.42, h, 0.36, a, 0.78);
  // Somebody has left a stick and a bundle: they are resting not far from here.
  s.logs.dye("#8a6d4e").rod([0.82, -0.05, 0.6], [0.1, 0.98, 0.14], 0.04, 0.032, 6);
  s.cloth.dye(style.cloth).turned(
    0.98,
    -0.04,
    0.5,
    [
      [0.2, 0],
      [0.29, 0.12],
      [0.27, 0.26],
      [0.09, 0.42],
      [0.06, 0.47],
      [0.15, 0.58],
    ],
    9,
  );
  s.logs.dye("#cbb27e").turned(
    0.98,
    0.36,
    0.5,
    [
      [0.1, 0],
      [0.1, 0.07],
    ],
    8,
  );
  const arrows = [
    [2.78, 0.26, "#f2dfb8"],
    [2.38, Math.PI - 0.24, "#dcc194"],
    [1.98, -0.3, "#ead3a6"],
    [1.58, Math.PI + 0.32, "#f0dcb4"],
    [1.18, 0.1, "#d8bc8e"],
  ] as const;
  // Every board is nailed to the side of the post one comes from.
  const side = (turn: number) => (Math.cos(turn) > 0 ? 0.16 : -0.16);
  const flat = (points: ReadonlyArray<readonly [number, number]>, z: number) => points.map(([x, y]): Vec => [x, y, z]);
  return {
    body: s,
    limbs: arrows.map(([y, turn, paint], i): Limb => {
      const b = new Stuff();
      const z = side(turn);
      const [tail, neck, tip, half] = [-0.5, 1.2, 1.5, 0.17];
      board(
        b.planks.dye(paint),
        flat(
          [
            [tail, -half],
            [neck, -half],
            [tip, 0],
            [neck, half],
            [tail, half],
          ],
          z + 0.04,
        ),
        [0, 0, -0.08],
      );
      board(
        b.cloth.dye(style.cloth),
        flat(
          [
            [neck, -half - 0.004],
            [tip + 0.01, 0],
            [neck, half + 0.004],
            [neck + 0.06, 0],
          ],
          z + 0.046,
        ),
        [0, 0, -0.092],
      );
      b.metal.dye("#4c4439").box(0, -0.03, z, 0.06, 0.06, 0.11);
      return {
        stuff: b,
        at: [0.02, y, 0],
        // One after another, as if a wind had gone down the post.
        pose: (_, since) => ({ turn: [0, turn + 0.3 * fading(Math.max(0, since - i * 0.08), 8, 1.5), 0] }),
      };
    }),
    boards: arrows.map(([, turn], limb) => ({ limb, at: [0.38, 0, side(turn)], wide: 1.44, high: 0.27, half: 0.04 })),
    tall: 3.5,
    yaw: 0.24,
  };
}

/** A swing dressed with flowers, and a rag doll on it: she has a cross instead of a face, as such dolls do. */
function swing(style: Style): Thing {
  const s = new Stuff();
  const top = 3.1;
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      s.logs.dye(wood).rod([x * 1.28, -0.3, z * 0.82], [x * 1.12, top + 0.12, z * 0.03], 0.085, 0.07, 7);
      s.stone.dye(z > 0 ? "#b0a593" : "#978d7e").box(x * 1.28, -0.08, z * 0.82, 0.34, 0.2, 0.32, x * z * 0.5, 0.74);
    }
    s.logs.dye(dark).rod([x * 1.21, 1.3, -0.5], [x * 1.21, 1.3, 0.5], 0.05, 0.05, 6);
    // Ribbons of the nation at both ends of the beam.
    for (const [i, color] of [style.cloth, "#e9e0c9", style.cloth2].entries()) {
      const [near, far] = [x * (1.4 + i * 0.05), x * (1.45 + i * 0.05)].sort((a, b) => a - b) as [number, number];
      for (const [front, z] of [
        [1, 0.012],
        [-1, -0.012],
      ] as const) {
        const face: Vec[] = [
          [near, top - 0.75 - i * 0.14, z + 0.02 * i],
          [far, top - 0.75 - i * 0.14, z + 0.02 * i],
          [far, top, z + 0.02 * i],
          [near, top, z + 0.02 * i],
        ];
        s.cloth.dye(color).face(front > 0 ? face : face.reverse());
      }
    }
  }
  s.logs.dye(wood).rod([-1.56, top, 0], [1.56, top, 0], 0.095, 0.095, 8);
  // A garland along the beam: leaves with a flower in every hollow.
  const petals = ["#d8483a", "#f0c24b", "#f3ead6", "#5c86c4", "#d8483a", "#f0c24b", "#f3ead6"];
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const [x, y] = [-1.02 + t * 2.04, top - 0.1 - 0.2 * Math.abs(Math.sin(t * TAU))];
    ball(s.leaves.dye(i % 2 ? "#7fa04a" : "#5f8438"), x, y, 0.1, 0.105, 6);
    if (i % 2 === 0) {
      ball(s.cloth.dye(petals[i / 2] as string), x, y, 0.185, 0.075, 7);
      ball(s.cloth.dye("#7a4a22"), x, y, 0.245, 0.03, 6);
    }
  }
  const g = new Stuff();
  const seat = -2.36;
  for (const x of [-1, 1]) {
    g.logs.dye("#cbb27e").rod([x * 0.5, 0, 0], [x * 0.5, seat - 0.02, 0], 0.028, 0.028, 5);
    for (let i = 0; i < 5; i++) {
      const y = -0.5 - i * 0.36;
      ball(g.leaves.dye(i % 2 ? "#6f9440" : "#86a94e"), x * 0.5, y, 0, 0.07, 6);
      if (i % 2 === 0) ball(g.cloth.dye(petals[i + (x > 0 ? 1 : 0)] as string), x * 0.5, y, 0.07, 0.05, 6);
    }
  }
  const plank = (y: number): Vec[] => [
    [-0.64, y, 0.21],
    [0.64, y, 0.21],
    [0.64, y, -0.21],
    [-0.64, y, -0.21],
  ];
  board(g.planks.dye("#e4c795"), plank(seat + 0.05), [0, -0.08, 0]);
  // The doll: a skirt, an apron, a shirt with rolled arms, a head and a kerchief.
  const lap = seat + 0.05;
  g.cloth.dye(style.cloth).turned(
    0,
    lap,
    0,
    [
      [0.3, 0],
      [0.27, 0.16],
      [0.16, 0.42],
      [0.09, 0.52],
    ],
    10,
  );
  g.cloth.dye("#f0dfae").turned(
    0,
    lap + 0.05,
    0,
    [
      [0.302, 0],
      [0.293, 0.05],
    ],
    10,
  );
  g.cloth.dye("#f6efdf").face([
    [-0.1, lap + 0.1, 0.305],
    [0.1, lap + 0.1, 0.305],
    [0.06, lap + 0.46, 0.155],
    [-0.06, lap + 0.46, 0.155],
  ]);
  g.cloth.dye("#f4ead2").turned(
    0,
    lap + 0.5,
    0,
    [
      [0.1, 0],
      [0.145, 0.1],
      [0.1, 0.27],
      [0.06, 0.33],
    ],
    9,
  );
  for (const x of [-1, 1]) {
    g.cloth.dye("#f4ead2").rod([0, lap + 0.71, 0], [x * 0.4, lap + 0.62, 0.05], 0.062, 0.055, 7);
    g.cloth.dye("#c4372b").rod([x * 0.29, lap + 0.645, 0.036], [x * 0.325, lap + 0.637, 0.041], 0.066, 0.066, 7);
  }
  const face = lap + 0.98;
  ball(g.cloth.dye("#f3e6cb"), 0, face, 0.01, 0.165, 10);
  g.cloth.dye("#c4372b").box(0, face - 0.12, 0.165, 0.035, 0.25, 0.03);
  g.cloth.dye("#3f76a8").box(0, face - 0.015, 0.168, 0.24, 0.035, 0.03);
  g.cloth.dye("#e3ab3c").turned(
    0,
    face - 0.02,
    -0.035,
    [
      [0.186, 0],
      [0.176, 0.09],
      [0.115, 0.17],
      [0.01, 0.2],
    ],
    10,
  );
  return {
    body: s,
    limbs: [
      {
        stuff: g,
        at: [0, top, 0],
        // It never quite stands still, and goes high after a push: as long as a rope of this length asks for.
        pose: (time, since) => ({
          turn: [
            0.06 * Math.sin(time * 1.1) + (since < 16 ? 0.62 * Math.sin(since * 2.1) * Math.exp(-since * 0.19) : 0),
            0,
            0,
          ],
        }),
      },
    ],
    tall: 3.4,
    yaw: 0.62,
  };
}

export const things: Record<string, (style: Style) => Thing> = {
  hives,
  skull,
  banner,
  cannon,
  bunchuk,
  stork,
  baba,
  cauldron,
  waymark,
  swing,
  star,
};
