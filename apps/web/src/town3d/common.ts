import { createRng, type Rng } from "@atlas/shared";
import { type Box, band, chimney, cornersOf, feastHall, round, turret } from "../battle3d/town";
import { barracks } from "./barracks";
import {
  across,
  awning,
  barrel,
  bed,
  brazier,
  crate,
  door,
  flagpole,
  foot,
  hay,
  lantern,
  logBox,
  octagon,
  pane,
  pear,
  pillar,
  plastered,
  porch,
  post,
  rect,
  roofed,
  sack,
  spike,
  squareTower,
  stall,
  steps,
  streetLamp,
  wattle,
} from "./kit";
import type { Stuff } from "./paints";
import type { Style } from "./plan";
import { container } from "./zona";

/** Draws a building of a level, around 0, 0, with its front to the south. */
export type Maker = (s: Stuff, level: number, style: Style) => void;

/** The bell house on the ridge: four posts, a hat of shingles, a bell. */
function belfry(s: Stuff, x: number, z: number, y: number, style: Style, big = 1): void {
  const r = 1 * big;
  s.planks.dye("#8a7156").box(x, y - 0.5, z, r * 2.5, 0.65, r * 2.5);
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    post(s, x + u * r, z + v * r, y, y + 1.9 * big, 0.24);
  }
  s.metal.dye("#c39245").turned(
    x,
    y + 0.65 * big,
    z,
    [
      [0.46 * big, 0],
      [0.38 * big, 0.12 * big],
      [0.27 * big, 0.5 * big],
      [0.12 * big, 0.68 * big],
      [0.02, 0.72 * big],
    ],
    10,
  );
  roofed(s, style, rect(x, z, r * 1.15, r * 1.12), y + 1.9 * big, 1.25 * big, {
    as: style.roof === "thatch" ? "shingle" : style.roof,
    hip: r,
    eave: 0.5,
  });
  spike(s, x, y + 3.1 * big, z, style.metal, 0.9 * big);
}

/** A notice board: the news of the town. */
function board(s: Stuff, x: number, z: number, yaw = 0): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  for (const k of [-0.8, 0.8]) post(s, x + cos * k, z - sin * k, 0, 2.2, 0.16);
  s.planks.dye("#80664b").box(x, 0.95, z, 1.7, 1, 0.1, yaw);
  s.cloth.dye("#e6dcc0");
  for (const [u, y] of [
    [-0.45, 1.25],
    [0.08, 1.4],
    [0.5, 1.15],
  ] as const) {
    s.cloth.box(x + cos * u + sin * 0.07, y, z - sin * u + cos * 0.07, 0.36, 0.46, 0.02, yaw);
  }
}

/**
 * The heart of the town: a stone and log hall, then wings and a tower, then something seen from afar.
 * `tight`: on a battlefield it has fifteen metres and no more. The wings are gone, the towers stand at the corners
 * of the hall, and the hall and every tower can be opened apart.
 */
export const townHall = (s: Stuff, level: number, style: Style, tight = false): void => {
  const rng = createRng(71 + level);
  const zona = style.house === "shed";
  const prince = style.house === "log";
  const stone = zona ? "#bdbab0" : prince ? "#e9e4d8" : "#c9bda6";
  const wall = zona ? s.concrete : s.stone;
  const hall = rect(0, 0, 6.6, 4.6);
  const upper = rect(0, 0, 6.9, 4.9);
  const lower = { every: 2.6, size: [0.9, 1.3], lit: 0.6, shape: wall } as const;
  const corners: ReadonlyArray<readonly [number, number]> = tight
    ? [
        [-6.3, 4.9],
        [6.3, 4.9],
        [6.3, -5.2],
        [-6.3, -5.2],
      ]
    : [
        [-13, 7.2],
        [13, 7.2],
        [13, -7.6],
        [-13, -7.6],
      ];
  // Flags fly on while the hall is open.
  const poles = tight ? 6.9 : 7.6;
  flagpole(s, -poles, poles, 8.5, style);
  if (level > 2) flagpole(s, poles, poles, 9.5, style, 0, 1.3);
  const main = tight ? s.unit([cornersOf(hall)], { left: 3.2 }) : 0;
  const tower = (x: number, z: number, r: number) => {
    if (tight) s.unit([round(x, z, r)], { left: 3.2 });
  };
  if (tight) feastHall(s, hall);
  foot(s, hall, 0.8, 0.25);
  plastered(s, rng, hall, 0.2, 3.9, stone, lower);
  band(s.planks.dye("#6d5540"), cornersOf(hall), 3.75, 0.25, 0.4);
  if (zona) plastered(s, rng, upper, 3.9, 6.9, "#b5b2a6", { shape: s.rust, every: 2.3 });
  else {
    logBox(s, { ...upper, a: upper.a - 0.1, b: upper.b - 0.1 }, 3.95, 6.9);
    for (const x of [-4.6, -2.3, 0, 2.3, 4.6]) {
      pane(s, x, 4.75, 5.0, 0, 0.95, 1.15, x !== 0);
      pane(s, x, 4.75, -5.0, Math.PI, 0.95, 1.15, x > 0);
    }
    for (const z of [-2, 2]) {
      pane(s, 7.0, 4.75, z, Math.PI / 2, 0.95, 1.15, true);
      pane(s, -7.0, 4.75, z, -Math.PI / 2, 0.95, 1.15, z > 0);
    }
  }
  roofed(s, style, upper, 6.9, 3.6, {
    as: style.roof === "thatch" ? "shingle" : style.roof,
    hip: 3.4,
    eave: 0.95,
  });
  door(s, 0, 4.66, 0, 2, 2.6);
  porch(s, 0, 4.6, 3.6, 2, 3, style.roof === "slate" ? s.slate : zona ? s.rust : s.shingle);
  steps(s, 0, 6.2, 4.2, 3);
  lantern(s, -2.3, 2.5, 5.0);
  lantern(s, 2.3, 2.5, 5.0);
  if (!tight) board(s, 5.2, 7.4, -0.2);
  s.extras.smokes.push({ at: [3.4, 11, -1.2], big: 1 });
  chimney(s, rng, 3.4, -1.2, 8.4, 2.4, 0);
  if (level === 1) belfry(s, 0, 0, 10.3, style);
  if (level < 2) return;

  // Two wings turn their gables to the square.
  for (const k of tight ? [] : [-1, 1]) {
    const wing = across(k * 9.4, 1.6, 5.4, 3);
    foot(s, wing, 0.8, 0.22);
    plastered(s, rng, wing, 0.2, 3.7, stone, lower);
    const over = across(k * 9.4, 1.6, 5.6, 3.2);
    band(s.planks.dye("#6d5540"), cornersOf(wing), 3.6, 0.22, 0.35);
    plastered(s, rng, over, 3.8, 6, style.wash[0] as string, { shape: zona ? s.concrete : s.timber, every: 2.4 });
    roofed(s, style, over, 6, 3.6, {
      as: zona ? "rust" : prince ? "slate" : "shingle",
      eave: 0.6,
    });
    pane(s, k * 9.4, 6.6, 7.25, 0, 0.9, 1.3, true);
    s.extras.smokes.push({ at: [k * 9.4, 10.6, -2], big: 0.8 });
    chimney(s, rng, k * 9.4 + 0.6, -2, 7.6, 2.3, 0);
  }
  // The watch tower behind the hall.
  const tall = level > 2 ? 21 : 15;
  tower(0, -4.4, 3);
  if (zona) {
    plastered(s, rng, rect(0, -4.2, 2.7, 2.7), 0, tall, "#b9b7ac", { shape: s.concrete, every: 2.6, lit: 0.4 });
    band(s.concrete.dye("#8f8d84"), cornersOf(rect(0, -4.2, 2.7, 2.7)), tall - 0.3, 0.6, 0.5);
    // A mast with ropes, a dish and a red light.
    s.metal.dye("#6d6a62").rod([0, tall, -4.2], [0, tall + 9, -4.2], 0.16, 0.06, 6);
    for (const [u, v] of [
      [-2.4, -6.6],
      [2.4, -6.6],
      [2.4, -1.8],
      [-2.4, -1.8],
    ] as const) {
      s.metal.rod([u, tall + 0.3, v], [0, tall + 7, -4.2], 0.03, 0.03, 4);
    }
    s.metal.dye("#a9a596").turned(
      1.5,
      tall + 1,
      -3.2,
      [
        [0.1, 0],
        [0.9, 0.28],
        [1.3, 0.75],
      ],
      14,
    );
    s.glow.dye("#ff4a30").turned(0, tall + 9, -4.2, [
      [0.16, 0],
      [0.2, 0.18],
      [0.02, 0.36],
    ]);
    s.extras.lamps.push({ at: [0, tall + 9.2, -4.2], big: 1.4 });
  } else if (prince) {
    turret(s, s.slate, 0, -4.4, 0, tall, 3, 9.5, stone);
    if (tight) s.again(main);
    if (level === 2) belfry(s, 0, 0.4, 10.3, style, 0.8);
  } else {
    octagon(s, 0, -4.4, 3.3, 0, 9, s.stone, stone, false);
    octagon(s, 0, -4.4, 2.9, 9, tall - 3, s.plaster, style.wash[0] as string);
    band(s.stone.dye("#cfc4ae"), cornersOf(rect(0, -4.4, 2.4, 2.4)), 8.8, 0.4, 0.3);
    s.shingle.dye("#cbb79c").turned(
      0,
      tall - 3.2,
      -4.4,
      [
        [3.9, 0],
        [2.2, 1.5],
      ],
      8,
    );
    octagon(s, 0, -4.4, 1.9, tall - 1.8, tall, s.plaster, style.wash[0] as string);
    pear(s, 0, -4.4, tall, 1.9, "#5f8b7c", style.metal);
  }
  if (!tight) {
    streetLamp(s, -5, 9.6);
    streetLamp(s, 4.6, 9.6);
  }
  if (level < 3) return;

  // The third level is seen from the other bank of the river.
  const spire = (x: number, z: number, high: number, r = 2) => {
    if (zona) {
      plastered(s, rng, rect(x, z, r * 0.85, r * 0.85), 0, high, "#aeaca0", {
        shape: s.concrete,
        every: 1.6,
        lit: 0.8,
      });
      roofed(s, style, rect(x, z, r * 0.95, r * 0.95), high, 1.2, { hip: r * 0.9, eave: 0.4 });
      s.glow.dye("#fff0c0").box(x, high - 1, z + r * 0.95, 0.9, 0.5, 0.2);
      s.extras.lamps.push({ at: [x, high - 0.7, z + r * 0.95 + 0.2], big: 2.4 });
    } else if (prince) turret(s, s.slate, x, z, 0, high, r * 0.95, r * 3.25, stone);
    else {
      octagon(s, x, z, r, 0, high * 0.62, s.stone, stone, false);
      octagon(s, x, z, r * 0.875, high * 0.62, high, s.plaster, style.wash[0] as string);
      pear(s, x, z, high, r * 0.775, "#5f8b7c", style.metal);
    }
  };
  corners.forEach(([x, z], i) => {
    tower(x, z, 2);
    spire(x, z, i < 2 ? 9.5 : 12.5);
  });
  if (tight) s.again(main);
  // Walls between the corner towers, a terrace before the door.
  const line = zona ? s.concrete : s.stone;
  const tone = zona ? "#a3a196" : stone;
  const sides = [
    [corners[1], corners[2]],
    [corners[2], corners[3]],
    [corners[3], corners[0]],
  ] as const;
  for (const [a, b] of tight ? [] : sides) {
    if (!a || !b) continue;
    const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    line.dye(tone).box(mx, 0, mz, long, 4.2, 1.1, yaw);
    const n = Math.floor(long / 1.5);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      line.box(a[0] + (b[0] - a[0]) * t, 4.2, a[1] + (b[1] - a[1]) * t, 0.8, 0.8, 0.5, yaw);
    }
  }
  if (prince) {
    // A white church hall with golden helmets stands behind the tower.
    for (const [x, y, z, r] of [
      [-4.4, 12, -4.4, 1.6],
      [4.4, 12, -4.4, 1.6],
    ] as const) {
      octagon(s, x, z, r, 6, y, s.plaster, "#eeeadf");
      s.metal.dye("#d9b254").turned(
        x,
        y,
        z,
        [
          [r * 1.12, -0.1],
          [r * 1.16, r * 0.5],
          [r * 0.96, r * 1.1],
          [r * 0.5, r * 1.75],
          [r * 0.12, r * 2.3],
          [0.05, r * 2.7],
        ],
        16,
      );
      spike(s, x, y + r * 2.6, z, "#d9b254");
    }
  } else if (!zona) {
    for (const x of [-4.2, 4.2]) {
      octagon(s, x, -3.6, 1.5, 7, 12.4, s.plaster, style.wash[0] as string);
      pear(s, x, -3.6, 12.4, 1.35, "#5f8b7c", style.metal);
    }
  }
  if (tight) return;
  for (const x of [-3.4, 3.4]) brazier(s, x, 9);
  if (level < 4) return;

  // The fourth: a guest house behind the tower, between two slender ones.
  const guests = rect(0, -11.4, 7.4, 2.5);
  foot(s, guests, 0.8, 0.2);
  plastered(s, rng, guests, 0.1, 7.6, stone, { ...lower, every: 2.2, lit: 0.75 });
  band(s.planks.dye("#6d5540"), cornersOf(guests), 4.1, 0.25, 0.3);
  roofed(s, style, guests, 7.6, 3.2, { as: zona ? "rust" : prince ? "slate" : "shingle", hip: 2.4, eave: 0.7 });
  for (const x of [-9, 9]) spire(x, -11.4, 17, 1.8);
  flagpole(s, -5.4, -11.4, 14, style);
  flagpole(s, 5.4, -11.4, 14, style, 0, 1.3);
  if (level < 5) return;

  // The fifth: the great tower of twenty houses, and lights on both sides of the way to the door.
  spire(0, -14.4, 27, 3.1);
  flagpole(s, 0, -10.6, 18, style, 0, 1.8);
  for (const x of [-7.2, 7.2]) {
    spire(x, 11.6, 6.4, 1.3);
    brazier(s, x, 9.2);
  }
};

/** A barn on stone feet, then a loft with a hoist, then round towers for the grain. */
const storage: Maker = (s, level, style) => {
  const zona = style.house === "shed";
  const long = level > 1 ? 6.4 : 5;
  const b = rect(0, -0.6, long, 3.2);
  const [y0, y1] = [1, level > 1 ? 5 : 3.9];
  for (let i = 0; i < 5; i++) {
    for (const z of [-3.4, -0.6, 2.2]) {
      s.stone.dye("#a89d8b").box((i / 4 - 0.5) * long * 1.9, -0.3, z, 0.95, 1.2, 0.95, 0, 0.78);
    }
  }
  s.planks.dye("#94795a").box(0, 0.82, 0.4, long * 2 + 0.8, 0.24, 9);
  if (zona) plastered(s, createRng(5), b, y0, y1, "#c9bca8", { shape: s.rust, every: 3.4, lit: 0.3 });
  else logBox(s, b, y0, y1, "#a08160", 0.21);
  roofed(s, style, { ...b, y: 0.4, b: 4.4 }, y1, level > 1 ? 3.6 : 3.1, {
    as: style.roof === "thatch" ? "shingle" : style.roof,
    eave: 0.8,
  });
  for (const x of [-1, -0.34, 0.34, 1]) pillar(s, x * long, 4.4, 1, y1, 0.32, null);
  // The open door, warm light inside, a ramp for carts.
  s.glow.dye("#a0621f").box(0, 1.05, 2.66, 2.3, 2.3, 0.06);
  s.planks.dye("#7a5c40").box(-1.9, 1.05, 3.1, 0.14, 2.4, 1.2, 0.35).box(1.9, 1.05, 3.1, 0.14, 2.4, 1.2, -0.35);
  s.planks.dye("#9d8160").face([
    [-1.5, 0.02, 8],
    [1.5, 0.02, 8],
    [1.5, 1.07, 4.8],
    [-1.5, 1.07, 4.8],
  ]);
  for (const k of [-1.5, 1.5]) s.logs.dye("#6b543f").rod([k, 0.02, 8], [k, 1.07, 4.8], 0.1, 0.1, 5);
  lantern(s, 1.7, 3.4, 3.4);
  for (const [x, z] of [
    [-3.6, 3.6],
    [-2.8, 3.9],
    [3.4, 3.7],
  ] as const)
    barrel(s, x, z, 1.05);
  for (const [x, z] of [
    [2.6, 3.4],
    [4.2, 3.3],
    [3.1, 2.9],
  ] as const)
    sack(s, x, z, 1.05);
  crate(s, -5.4, 6.4, 0, 1, 0.3);
  crate(s, -4.3, 6.8, 0, 0.8, -0.2);
  barrel(s, 4.7, 6.6);
  if (level < 2) return;

  // A loft with a hoist over the ramp.
  const loft = across(0, 2.6, 2.6, 1.7);
  s.planks.dye("#8f7454");
  plastered(s, createRng(9), loft, y1 - 0.2, y1 + 1.9, "#a78a68", { shape: s.planks, every: 0 });
  roofed(s, style, loft, y1 + 1.9, 1.9, { as: style.roof === "thatch" ? "shingle" : style.roof, eave: 0.45 });
  s.planks.dye("#4f3b2a").box(0, y1 + 0.2, 5.24, 1.2, 1.4, 0.06);
  s.logs.dye("#6b543f").rod([0, y1 + 2.5, 4.4], [0, y1 + 2.6, 7], 0.13, 0.1, 6);
  s.logs.dye("#b7a17c").rod([0, y1 + 2.5, 6.8], [0, 2.9, 6.8], 0.03, 0.03, 4);
  crate(s, 0, 6.8, 2.1, 0.9, 0.4);
  hay(s, -8, 1.4, 1.5, 2.6);
  wattle(s, [-9.6, 5.4], [-6.6, 7.6]);
  if (level < 3) return;

  for (const [x, z, high] of [
    [-6.6, -5.4, 8.4],
    [6.8, -5.2, 7.2],
  ] as const) {
    const shape = zona ? s.concrete : s.stone;
    shape.dye(zona ? "#b8b6ab" : "#cdc1aa").turned(
      x,
      -0.4,
      z,
      [
        [3, 0],
        [2.6, 1.2],
        [2.5, high],
        [2.8, high + 0.2],
        [2.8, high + 0.5],
      ],
      16,
    );
    for (const y of [2.4, 4.6, 6.8]) {
      if (y < high)
        s.metal.dye("#6a5c4c").turned(
          x,
          y,
          z,
          [
            [2.58, 0],
            [2.6, 0.18],
          ],
          16,
        );
    }
    const cone = style.roof === "slate" ? s.slate : zona ? s.rust : s.shingle;
    cone.dye("#e6dccb").turned(
      x,
      high + 0.2,
      z,
      [
        [3.4, 0],
        [1.8, 1.6],
        [0.5, 3.2],
        [0.05, 3.7],
      ],
      16,
    );
    spike(s, x, high + 3.7, z, style.metal);
  }
  s.planks.dye("#8a7156").box(0, 6, -5.3, 11, 0.24, 1.2);
};

/** The market hall with the scales, then rows of stalls, then a clock tower and a fountain. */
const market: Maker = (s, level, style) => {
  const rng = createRng(33);
  const as = style.roof === "thatch" ? "shingle" : style.roof;
  const colors: ReadonlyArray<readonly [string, string]> = [
    [style.cloth, "#e6dcc0"],
    ["#c08a32", "#efe4c6"],
    ["#4f7d6e", "#e6dcc0"],
    [style.cloth2, "#8a6f4c"],
  ];
  const hall = rect(0, -2, 6.6, 3.4);
  s.stone.dye("#b5aa98").box(0, -0.2, -2, 14.6, 0.36, 8.2);
  for (const x of [-6, -2, 2, 6]) {
    pillar(s, x, 1, 0.1, 3.7, 0.4, "x");
    pillar(s, x, -5, 0.1, 3.7, 0.4, "x");
  }
  for (const z of [1, -5]) s.logs.dye("#7a6048").rod([-7, 3.7, z], [7, 3.7, z], 0.19, 0.19, 6);
  for (const x of [-6, -2, 2, 6]) s.logs.rod([x, 3.7, -5.6], [x, 3.7, 1.6], 0.15, 0.15, 6);
  roofed(s, style, hall, 3.8, 3.5, { as, eave: 1 });
  spike(s, -6.9, 7.2, -2, style.metal, 0.8);
  spike(s, 6.9, 7.2, -2, style.metal, 0.8);
  // The scales in the middle.
  s.logs.dye("#5a4635").rod([0, 3.7, -2], [0, 2.7, -2], 0.05, 0.05, 5);
  s.metal.dye("#c39245").rod([-1.1, 2.75, -2], [1.1, 2.65, -2], 0.05, 0.05, 6);
  for (const k of [-1, 1]) {
    s.metal
      .rod([k * 1.1, 2.7, -2], [k * 1.1 - 0.3, 1.5, -2], 0.015, 0.015, 3)
      .rod([k * 1.1, 2.7, -2], [k * 1.1 + 0.3, 1.5, -2], 0.015, 0.015, 3);
    s.metal.turned(
      k * 1.1,
      1.4,
      -2,
      [
        [0.05, 0],
        [0.32, 0.08],
        [0.4, 0.16],
      ],
      10,
    );
  }
  for (const [x, i] of [
    [-4, 0],
    [4, 1],
  ] as const) {
    stall(s, rng, x, -0.4, 2.8, 0, 0.15);
    awning(s, x, -0.4, 3, 1.5, 2.3, colors[i] as readonly [string, string]);
    stall(s, rng, x, -4, 2.8, Math.PI, 0.15);
  }
  for (const x of [-2, 2, 6]) lantern(s, x, 2.9, 1.3);
  barrel(s, 6.9, 2.2);
  sack(s, -6.8, 2.4);
  sack(s, -6.2, 2.9, 0, 0.9, "#b59b70");
  s.extras.folk.push({ at: [-4, 0.15, -1.6], yaw: 0, who: "trader", clip: "idle" });
  s.extras.folk.push({ at: [-3.2, 0, 1.6], yaw: Math.PI - 0.3, who: "woman", clip: "idle" });
  s.extras.folk.push({ at: [3.8, 0, 1.8], yaw: Math.PI, who: "man", clip: "idle" });
  if (level < 2) return;

  for (const [x, z, yaw, i] of [
    [-8.6, 4.6, 0.7, 2],
    [-3.2, 7, 0.1, 3],
    [2.6, 7.2, -0.15, 0],
    [8.2, 4.8, -0.7, 1],
  ] as const) {
    awning(s, x, z, 3.1, 2, 2.3, colors[i] as readonly [string, string], yaw + Math.PI);
    stall(s, rng, x - Math.sin(yaw) * 0.3, z - Math.cos(yaw) * 0.3, 2.7, yaw + Math.PI);
    crate(s, x + Math.cos(yaw) * 2.1, z - Math.sin(yaw) * 2.1, 0, 0.75, yaw);
  }
  s.extras.folk.push({ at: [-3, 0, 5.2], yaw: 0.1, who: "woman", clip: "idle" });
  s.extras.folk.push({ at: [2.4, 0, 5.4], yaw: 0.2, who: "man", clip: "cheer" });
  streetLamp(s, 0, 4.2);
  if (level < 3) return;

  // The clock tower where the weights of the town are kept.
  squareTower(s, rng, 9.6, -4.6, 1.8, 0, 9.4, {
    roof: as === "slate" ? s.slate : as === "rust" ? s.rust : s.shingle,
    roofTone: "#e6dccb",
    cone: 4,
    tip: style.metal,
    stone: style.house === "log" ? "#e9e4d8" : "#cfc4ae",
  });
  for (const [x, z, yaw] of [
    [9.6, -2.74, 0],
    [7.74, -4.6, -Math.PI / 2],
    [11.46, -4.6, Math.PI / 2],
  ] as const) {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    s.glow.dye("#f2e2b4", 0.55).face(
      Array.from({ length: 14 }, (_, i) => {
        const a = -(i / 14) * Math.PI * 2;
        return [
          x + cos * Math.sin(a) * 0.95 + sin * 0.08,
          7.6 + Math.cos(a) * 0.95,
          z - sin * Math.sin(a) * 0.95 + cos * 0.08,
        ] as const;
      }),
    );
    s.metal.dye("#2f2a24");
    s.metal.rod(
      [x + sin * 0.12, 7.6, z + cos * 0.12],
      [x + sin * 0.12 + cos * 0.42, 7.95, z + cos * 0.12 - sin * 0.42],
      0.05,
      0.03,
      4,
    );
    s.metal.rod([x + sin * 0.12, 7.6, z + cos * 0.12], [x + sin * 0.12, 8.35, z + cos * 0.12], 0.04, 0.02, 4);
  }
  // A fountain with a coin dish.
  s.stone.dye("#c8bda8").turned(
    0,
    -0.1,
    9.6,
    [
      [2.1, 0],
      [2.1, 0.75],
      [1.8, 0.75],
      [1.8, 0.45],
      [0.3, 0.45],
      [0.24, 1.7],
      [0.85, 1.95],
      [0.9, 2.1],
      [0.1, 2.05],
      [0.12, 2.7],
      [0.02, 2.9],
    ],
    18,
  );
  s.metal.dye("#8b9793").turned(
    0,
    0.5,
    9.6,
    [
      [1.82, 0],
      [0.02, 0.01],
    ],
    18,
  );
};

/** A white house with herbs, then a second wing with a healers' tower and gardens. */
const infirmary: Maker = (s, level, style) => {
  const rng = createRng(19);
  const wash = style.wash[0] as string;
  const main = rect(0, -1, 5.6, 2.9);
  foot(s, main, 0.45, 0.12, "#8d8372");
  plastered(s, rng, main, 0.1, 3.2, wash, { every: 2.6, lit: 0.8 });
  roofed(s, style, main, 3.2, 3.1, { eave: 0.95, hip: 2 });
  door(s, 0.4, 1.96, 0, 1.2, 2.2);
  lantern(s, 1.6, 2.3, 2.3);
  // Bunches of herbs dry under the eaves.
  for (let i = 0; i < 9; i++) {
    const x = -5 + i * 1.22;
    if (Math.abs(x - 0.4) < 0.9) continue;
    s.leaves.dye(["#7e9455", "#8fa35a", "#a68bb0", "#c7b65a"][i % 4] as string).turned(
      x,
      1.95,
      2.12,
      [
        [0.03, 1],
        [0.2, 0.45],
        [0.14, 0.02],
      ].reverse() as Array<[number, number]>,
      6,
    );
  }
  bed(s, -4.6, 4.8, 3.6, 1.3, ["#6f8c4a", "#8fa35a", "#a884b4", "#d0c063"]);
  bed(s, -4.6, 7, 3.6, 1.3, ["#87a05a", "#b06a6a", "#6f8c4a"]);
  wattle(s, [-7.2, 3.6], [-7.2, 8.4]);
  wattle(s, [-7.2, 8.4], [-1.8, 8.4]);
  // Linen on a rope.
  for (const x of [3.4, 8]) post(s, x, 5, 0, 2.2, 0.14);
  s.logs.dye("#b7a17c").rod([3.4, 2.1, 5], [8, 2.1, 5], 0.02, 0.02, 3);
  s.cloth.dye("#eee8da");
  for (let i = 0; i < 4; i++) {
    const x = 3.8 + i * 1.05;
    s.cloth.face([
      [x, 0.75 + (i % 2) * 0.2, 5.04],
      [x + 0.85, 0.7 + (i % 2) * 0.2, 5.1],
      [x + 0.85, 2.1, 5],
      [x, 2.1, 5],
    ]);
  }
  s.stone.dye("#a89d8b").turned(
    3.2,
    -0.1,
    7.6,
    [
      [0.95, 0],
      [0.95, 0.95],
      [0.7, 0.95],
      [0.7, 0.4],
      [0.01, 0.4],
    ],
    12,
  );
  for (const k of [-0.95, 0.95]) post(s, 3.2 + k, 7.6, 0, 2.3, 0.16);
  roofed(s, style, rect(3.2, 7.6, 1.2, 0.8), 2.2, 0.8, {
    as: style.roof === "slate" ? "slate" : "shingle",
    eave: 0.25,
  });
  chimney(s, rng, -2.6, -1.6, 4.4, 2.6, 0);
  s.extras.smokes.push({ at: [-2.6, 7.4, -1.6], big: 0.8 });
  s.extras.folk.push({ at: [-2.4, 0, 5.6], yaw: -1.4, who: "healer", clip: "idle" });
  if (level < 2) return;

  const wing = across(-6.6, -3.6, 4, 2.5);
  foot(s, wing, 0.45, 0.12, "#8d8372");
  plastered(s, rng, wing, 0.1, 3.2, wash, { every: 2.4, lit: 0.8 });
  roofed(s, style, wing, 3.2, 2.8, { eave: 0.9, hip: 1.8 });
  // The tower of healers: a green light burns on the top all night.
  octagon(s, 6.4, -4.4, 2.1, 0, 4, s.stone, "#cbbfa8", false);
  octagon(s, 6.4, -4.4, 1.9, 4, 7.4, s.plaster, wash);
  const roof = style.roof === "slate" ? s.slate : style.roof === "rust" ? s.rust : s.shingle;
  roof.dye("#dfd3bf").turned(
    6.4,
    7.3,
    -4.4,
    [
      [2.6, 0],
      [1.5, 1.3],
      [0.5, 2.6],
      [0.06, 3.2],
    ],
    8,
  );
  s.glow.dye("#7dffb0").turned(
    6.4,
    10.5,
    -4.4,
    [
      [0.1, 0],
      [0.3, 0.25],
      [0.26, 0.5],
      [0.02, 0.8],
    ],
    8,
  );
  s.extras.lamps.push({ at: [6.4, 10.9, -4.4], big: 1.8 });
  bed(s, 6.4, 1.8, 3, 1.2, ["#a884b4", "#6f8c4a", "#d0c063"]);
};

/** Old common card dwellings: a ring of mossy stones and a workshop with a wheel. */
const grove: Maker = (s, level) => {
  const n = level > 1 ? 9 : 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.35;
    const r = 6.2;
    const high = 2.6 + ((i * 5) % 4) * 0.45 + (level - 1) * 0.6;
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    s.rock.dye("#a9a996").box(x, -0.4, z, 1.5, high, 0.85, a + ((i % 3) - 1) * 0.12, 0.72);
    s.leaves.dye("#6f8443").box(x, high - 0.55, z, 1.2, 0.22, 0.76, a, 0.85);
    s.glow.dye("#8dffb8", 0.8).box(x - Math.sin(a) * 0.46, high * 0.45, z - Math.cos(a) * 0.46, 0.16, 0.62, 0.05, a);
    if (level > 1 && i % 3 === 0) {
      const b = ((i + 1) / n) * Math.PI * 2 + 0.35;
      s.rock
        .dye("#9c9c8a")
        .box(
          (x + Math.sin(b) * r) / 2,
          high - 0.4,
          (z + Math.cos(b) * r) / 2,
          Math.hypot(Math.sin(b) * r - x, Math.cos(b) * r - z) + 1.6,
          0.75,
          1,
          Math.atan2(-(Math.cos(b) * r - z), Math.sin(b) * r - x),
        );
    }
  }
  s.rock.dye("#8f8f7e").turned(
    0,
    -0.2,
    0,
    [
      [2.2, 0],
      [2, 0.7],
      [0.01, 0.8],
    ],
    9,
  );
  // An old oak in the middle, its roots over the stones.
  const top = level > 1 ? 6.4 : 5;
  s.logs.dye("#7a6a52").turned(
    0,
    0,
    0,
    [
      [1.25, 0],
      [0.8, 1.2],
      [0.62, 3],
      [0.7, top - 1],
      [0.2, top],
    ],
    9,
  );
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9;
    s.logs.rod([Math.sin(a) * 0.4, 0.9, Math.cos(a) * 0.4], [Math.sin(a) * 2.6, -0.1, Math.cos(a) * 2.6], 0.34, 0.1, 6);
    const reach = 2.4 + (i % 3) * 0.7;
    s.logs.rod(
      [0, top - 1.6 + (i % 3) * 0.4, 0],
      [Math.sin(a) * reach, top + 0.4 + (i % 2) * 0.9, Math.cos(a) * reach],
      0.3,
      0.09,
      6,
    );
  }
  s.extras.trees.push(
    { at: [0, top - 6.6, 0], big: 1.28 },
    { at: [1.5, top - 5.6, -0.8], big: 0.95 },
    { at: [-1.6, top - 5.4, 0.4], big: 0.9 },
  );
  s.extras.lamps.push({ at: [0, 1.6, 2], big: 2 });
};

const workshop: Maker = (s, level, style) => {
  const rng = createRng(47);
  const b = rect(0, -1, 5.6, 3.4);
  foot(s, b, 0.7);
  plastered(s, rng, b, 0.2, 4.2, "#b98f78", { shape: s.stone, every: 2.6, lit: 0.9, size: [1.1, 1.7] });
  roofed(s, style, b, 4.2, 2.7, { as: style.roof === "thatch" ? "shingle" : style.roof, eave: 0.6 });
  s.glow.dye("#ff8a35").box(-2.4, 0.1, 2.38, 2, 2.4, 0.08);
  s.stone
    .dye("#8d8372")
    .box(-3.6, 0, 2.6, 0.5, 2.9, 0.7)
    .box(-1.2, 0, 2.6, 0.5, 2.9, 0.7)
    .box(-2.4, 2.6, 2.6, 2.9, 0.5, 0.7);
  s.extras.fires.push({ at: [-2.4, 0.7, 2.5], big: 0.8 });
  s.extras.lamps.push({ at: [-2.4, 1.3, 2.9], big: 2.6 });
  door(s, 2.4, 2.46, 0, 1.3, 2.3);
  // An anvil under the open sky and a wheel that drives the hammers.
  s.logs.dye("#7a6048").turned(-3.4, 0, 5, [
    [0.42, 0],
    [0.4, 0.6],
    [0.01, 0.6],
  ]);
  s.metal.dye("#6d6d6e").box(-3.4, 0.6, 5, 0.9, 0.34, 0.36);
  s.extras.folk.push({ at: [-3.4, 0, 6], yaw: Math.PI, who: "smith", clip: "attack" });
  s.extras.wheels.push({ at: [6.2, 2.6, -1], yaw: Math.PI / 2, kind: "gear", big: 2.2, speed: 0.5 });
  for (let i = 0; i < level; i++) {
    const x = 3.6 - i * 3.4;
    s.stone.dye("#a97b66").turned(
      x,
      0,
      -3.6,
      [
        [1.1, 0],
        [0.8, 9 + i * 1.6],
        [1, 9.3 + i * 1.6],
        [1, 9.8 + i * 1.6],
        [0.6, 9.8 + i * 1.6],
      ],
      12,
    );
    s.extras.smokes.push({ at: [x, 10.2 + i * 1.6, -3.6], big: 1.8 });
  }
  crate(s, 5.4, 4, 0, 1, 0.4);
  barrel(s, 4.2, 4.4);
  if (level < 2) return;
  const wing = across(-7.4, -0.4, 4, 2.2);
  foot(s, wing, 0.6);
  plastered(s, rng, wing, 0.2, 3.4, "#b98f78", { shape: s.stone, every: 2.4, lit: 0.9 });
  roofed(s, style, wing, 3.4, 2, { as: style.roof === "thatch" ? "shingle" : style.roof, eave: 0.5 });
};

/** Blocks laid out in rows, some on top of the others: `n` of them, in no great order. */
function blocks(s: Stuff, rng: Rng, x: number, z: number, n: number, tone: string, yaw = 0): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  for (let i = 0; i < n; i++) {
    const [row, high] = [i % 3, Math.floor(i / 6)];
    const [u, v] = [(row - 1) * 1.15 + high * 0.3, (Math.floor(i / 3) % 2) * 0.85];
    const turned = yaw + (rng.next() - 0.5) * 0.1;
    s.stone
      .dye(tone, 0.9 + rng.next() * 0.16)
      .box(x + cos * u + sin * v, high * 0.62, z - sin * u + cos * v, 1.05, 0.6, 0.72, turned);
  }
}

/** Masons under a roof on posts; then their crane; then a tower they are building to show what they can. */
const masonry: Maker = (s, level, style) => {
  const rng = createRng(91);
  const zona = style.house === "shed";
  const tone = zona ? "#b3b0a4" : style.house === "log" ? "#e2ddd0" : "#c9bda6";
  const shed = rect(-3.2, -2.4, 3.6, 2.4);
  for (const x of [-6.4, -3.2, 0]) for (const z of [-4.4, -0.4]) pillar(s, x, z, 0, 3, 0.32, z > -1 ? "x" : null);
  s.logs
    .dye("#7a6650")
    .rod([-6.9, 3, -0.4], [0.5, 3, -0.4], 0.16, 0.16, 6)
    .rod([-6.9, 3, -4.4], [0.5, 3, -4.4], 0.16, 0.16, 6);
  roofed(s, style, shed, 3.1, 2.2, { as: style.roof === "thatch" ? "shingle" : style.roof, eave: 0.6 });
  // A block on the bench, half a cornice already.
  s.planks.dye("#8d7152").box(-3.4, 0.62, -1.9, 3, 0.16, 1.1);
  for (const x of [-4.6, -2.2]) s.planks.box(x, 0, -1.9, 0.2, 0.62, 0.9);
  s.stone.dye(tone, 1.08).box(-3.7, 0.78, -1.9, 1.1, 0.6, 0.8).box(-2.4, 0.78, -1.9, 0.5, 0.42, 0.6, 0.3);
  s.extras.folk.push({ at: [-3.4, 0, -0.7], yaw: Math.PI, who: "smith", clip: "attack" });
  lantern(s, 0, 2.3, -0.1);
  blocks(s, rng, 3.4, -3.4, 9, tone, 0.2);
  blocks(s, rng, -4.6, 3.6, 5, tone, -0.4);
  barrel(s, 1.2, -1.2);
  sack(s, 1.6, -3.9, 0, 1.2, "#cfc8b8");
  // The yard as they have measured it: pegs with a cord.
  const pegs: ReadonlyArray<readonly [number, number]> = [
    [-1.6, 3],
    [2.6, 2.4],
    [3.4, 6],
    [-0.8, 6.6],
  ];
  pegs.forEach(([x, z], i) => {
    const [tx, tz] = pegs[(i + 1) % pegs.length] as readonly [number, number];
    post(s, x, z, -0.2, 0.8, 0.12);
    s.cloth.dye("#d8c9a4").rod([x, 0.7, z], [tx, 0.7, tz], 0.025, 0.025, 4);
  });
  if (level < 2) return;

  // A crane with a wheel that somebody walks in.
  const [cx, cz] = [5.4, 1.4];
  s.planks.dye("#7c654d").box(cx, 0, cz, 2.8, 0.3, 2.8);
  s.logs
    .dye("#836a4d")
    .rod([cx, 0, cz], [cx, 6.6, cz], 0.24, 0.18, 8)
    .rod([cx + 1.2, 5, cz + 0.6], [cx - 4.6, 8.4, cz - 2.1], 0.17, 0.11, 7)
    .rod([cx - 1.2, 0.3, cz], [cx, 3.6, cz], 0.11, 0.1, 6)
    .rod([cx, 0.3, cz - 1.2], [cx, 3.6, cz], 0.11, 0.1, 6);
  s.extras.wheels.push({ at: [cx + 0.8, 1.7, cz + 0.4], yaw: 0.4, kind: "wheel", big: 1.5, speed: 0.35 });
  s.cloth.dye("#cdbb93").rod([cx - 4.4, 8.3, cz - 2], [cx - 4.4, 3.9, cz - 2], 0.04, 0.04, 4);
  s.stone.dye(tone).box(cx - 4.4, 3.2, cz - 2, 1.05, 0.66, 0.8, 0.5);
  blocks(s, rng, 5.8, 4.8, 12, tone, -0.3);
  s.extras.folk.push({ at: [3.9, 0, 4], yaw: 2.2, who: "man", clip: "idle" });
  if (level < 3) return;

  // A tower with teeth, and the boards they stand on.
  const [tx, tz, r] = [-6, -6.6, 1.9];
  octagon(s, tx, tz, r + 0.35, 0, 1, s.stone, tone, false);
  octagon(s, tx, tz, r, 1, 9.4, zona ? s.concrete : s.stone, tone);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    s.stone.dye(tone, 0.96).box(tx + Math.cos(a) * r, 9.4, tz + Math.sin(a) * r, 0.72, 0.95, 0.5, -a + Math.PI / 2);
  }
  for (const y of [3.4, 6.6]) {
    for (const [x, z, w, d] of [
      [tx, tz + r + 0.75, 5.4, 0.9],
      [tx + r + 0.75, tz, 0.9, 3.9],
    ] as const) {
      s.planks.dye("#a58663").box(x, y, z, w, 0.12, d);
    }
  }
  for (const [x, z] of [
    [tx - 2.5, tz + r + 1.1],
    [tx + 2.9, tz + r + 1.1],
    [tx + 2.9, tz - 1.8],
  ] as const) {
    post(s, x, z, 0, 8.2, 0.16);
  }
  flagpole(s, tx, tz, 3, style, 9.4, 0.8);
  blocks(s, rng, 1, -6.4, 12, tone, 0.1);
  streetLamp(s, 1.8, 0.8);
};

export const commonMakers: Record<string, Maker> = {
  "town-hall": townHall,
  storage,
  market,
  infirmary,
  "grove-dwelling-1": grove,
  "iron-workshop-1": workshop,
  masonry,
  barracks,
};

/** Houses of townspeople: white houses under straw, log houses under slate, huts of whatever was found. */
export function cottage(
  s: Stuff,
  style: Style,
  at: { x: number; y: number; z: number; yaw: number; size: number },
  seed: number,
): void {
  const rng = createRng(500 + seed * 13);
  if (style.house === "shed" && seed % 5 < 3) {
    container(s, rng, at, seed);
    return;
  }
  const { size } = at;
  const [dx, dy] = [Math.cos(at.yaw), -Math.sin(at.yaw)];
  const b: Box = { x: at.x, y: at.z, a: 3.6 * size, b: 2.4 * size, dx, dy };
  const wash = style.wash[seed % style.wash.length] as string;
  const base = at.y - 0.5;
  const top = at.y + 2.6 * size;
  const out = (u: number, v: number): readonly [number, number] => [b.x + dx * u - dy * v, b.y + dy * u + dx * v];
  band(s.stone.dye("#9d9280"), cornersOf(b), base, 0.95, 0.12);
  if (style.house === "log" && seed % 3 !== 0) logBox(s, b, at.y + 0.3, top, "#94785a", 0.17);
  else if (style.house === "shed") {
    plastered(s, rng, b, base + 0.4, top, wash, { shape: seed % 2 ? s.rust : s.concrete, every: 2.2, lit: 0.4 });
  } else plastered(s, rng, b, base + 0.4, top, wash, { every: 2.1, lit: 0.55, size: [0.8, 0.95] });
  if (style.house === "log") {
    for (const u of [-0.5, 0.5]) {
      const [x, z] = out(u * b.a, b.b + 0.16);
      pane(s, x, at.y + 1.05, z, at.yaw, 0.75, 0.9, rng.int(0, 2) > 0);
    }
  }
  roofed(s, style, b, top, 2.5 * size, { eave: 0.7, hip: style.roof === "slate" ? 0 : 1.2 });
  const [px, pz] = out(0, b.b + 0.08);
  door(s, px, pz, at.yaw, 0.95, 1.9, at.y - 0.1);
  if (seed % 2 === 0) {
    const [cx, cz] = out(b.a * 0.4, -b.b * 0.3);
    chimney(s, rng, cx, cz, top + 0.9 * size, 1.9, at.yaw);
    if (seed % 4 === 0) s.extras.smokes.push({ at: [cx, top + 3, cz], big: 0.55 });
  }
  if (seed % 3 === 0) {
    const [hx, hz] = out(b.a + 1.6, -0.6);
    s.thatch.dye("#e0c582").turned(
      hx,
      at.y - 0.2,
      hz,
      [
        [0.95, 0],
        [1.05, 0.6],
        [0.7, 1.4],
        [0.05, 2],
      ],
      9,
    );
  }
}
