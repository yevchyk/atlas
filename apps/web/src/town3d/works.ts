import type { Vec } from "../battle3d/shape";
import { barrel, crate, door, octagon, sack } from "./kit";
import type { Stuff } from "./paints";
import type { Plot, Style } from "./plan";

/** What a place looks like before the house stands on it, and while it is being built. */

const rope = "#b7a17c";
const pole = "#b89b72";

/** A pile of beams, stones and sacks of lime: everything a house begins with. */
function heap(s: Stuff, x: number, z: number, style: Style): void {
  for (let i = 0; i < 5; i++) {
    const [row, k] = i < 3 ? [0, i] : [1, i - 2.5];
    s.logs
      .dye(i % 2 ? "#a98a63" : "#96795a")
      .rod([x - 1.6, 0.2 + row * 0.33, z + k * 0.4], [x + 1.6, 0.2 + row * 0.33, z + k * 0.4], 0.19, 0.18, 7);
  }
  const stone = style.house === "shed" ? s.concrete.dye("#aeaca0") : s.stone.dye("#c0b5a0");
  for (let i = 0; i < 6; i++) {
    stone.box(x + 2.7 + (i % 3) * 0.62, i < 3 ? 0 : 0.42, z + (i % 2) * 0.1, 0.56, 0.4, 0.42, 0.06 * i, 0.94);
  }
}

/** Stakes with a rope around an empty place and a board that says it is waiting. */
export function emptyPlot(s: Stuff, plot: Plot, style: Style): void {
  const r = plot.reach * 0.62;
  const corners: Vec[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const [x, z] = [Math.sin(a) * r * 1.08, Math.cos(a) * r * 0.86];
    corners.push([x, 0.86, z]);
    s.logs.dye(pole).rod([x, -0.3, z], [x, 1.05, z], 0.07, 0.05, 5);
  }
  for (let i = 0; i < n; i++) {
    // The side towards the road stays open.
    if (i === n - 1) continue;
    const [a, b] = [corners[i] as Vec, corners[(i + 1) % n] as Vec];
    const m: Vec = [(a[0] + b[0]) / 2, 0.68, (a[2] + b[2]) / 2];
    s.logs.dye(rope).rod(a, m, 0.022, 0.022, 3).rod(m, b, 0.022, 0.022, 3);
  }
  heap(s, -r * 0.35, -r * 0.35, style);
  const z = r * 0.78;
  s.logs.dye("#7a6048").rod([1.7, -0.3, z], [1.7, 2.1, z], 0.08, 0.07, 6);
  s.planks
    .dye("#c0a077")
    .box(1.7, 1.25, z + 0.1, 1.7, 0.8, 0.07)
    .dye("#7a6048")
    .box(1.7, 2.02, z + 0.1, 1.9, 0.09, 0.14);
  // A house in three strokes.
  s.cloth.dye("#4c3627");
  s.cloth.face([
    [1.36, 1.38, z + 0.15],
    [2.04, 1.38, z + 0.15],
    [2.04, 1.62, z + 0.15],
    [1.7, 1.92, z + 0.15],
    [1.36, 1.62, z + 0.15],
  ]);
}

/**
 * Poles, planks and a crane around a house that grows. `high` is how far the work has come, metres;
 * the scaffolding stands a little over it.
 */
export function scaffold(s: Stuff, plot: Plot, high: number, style: Style): void {
  const [a, b] = [plot.reach * 0.72, plot.reach * 0.62];
  const storey = 2.6;
  const floors = Math.max(1, Math.ceil((high + 0.4) / storey));
  const top = floors * storey + 1.1;
  const [nx, nz] = [Math.max(3, Math.round((a * 2) / 3.9)), Math.max(3, Math.round((b * 2) / 3.9))];
  const sides: ReadonlyArray<{ n: number; at: (t: number, out: number) => readonly [number, number]; yaw: number }> = [
    { n: nx, at: (t, o) => [-a + 2 * a * t, b + o], yaw: 0 },
    { n: nz, at: (t, o) => [a + o, b - 2 * b * t], yaw: Math.PI / 2 },
    { n: nx, at: (t, o) => [a - 2 * a * t, -b - o], yaw: 0 },
    { n: nz, at: (t, o) => [-a - o, -b + 2 * b * t], yaw: Math.PI / 2 },
  ];
  for (const [i, side] of sides.entries()) {
    for (let k = 0; k <= side.n; k++) {
      const t = k / side.n;
      const lean = ((k * 7 + i * 3) % 5) * 0.03 - 0.06;
      for (const out of [0, 1]) {
        if (out === 0 && k === side.n) continue;
        const [x, z] = side.at(t, out);
        const up = top + (((k + i) * 5) % 4) * 0.3 - (out ? 0 : 0.7);
        s.logs.dye(pole, 0.85 + ((k * 3 + i) % 4) * 0.07).rod([x, -0.3, z], [x + lean, up, z - lean], 0.075, 0.06, 5);
      }
    }
    for (let f = 1; f <= floors; f++) {
      const y = f * storey;
      for (const out of [0, 1]) {
        const [p, q] = [side.at(0, out), side.at(1, out)];
        s.logs.dye(pole, 0.9).rod([p[0], y, p[1]], [q[0], y, q[1]], 0.045, 0.045, 5);
        if (out && f % 2) s.logs.rod([p[0], y + 1, p[1]], [q[0], y + 1, q[1]], 0.032, 0.032, 4);
      }
      // Planks: some are missing, that is how work looks.
      for (let k = 0; k < side.n; k++) {
        if ((k * 5 + f * 3 + i * 7) % 6 === 0) continue;
        const [x, z] = side.at((k + 0.5) / side.n, 0.5);
        const w = (side.yaw === 0 ? a : b) * (2 / side.n);
        s.planks.dye("#b79a70", 0.8 + ((k + f) % 4) * 0.07).box(x, y + 0.05, z, w + 0.12, 0.07, 0.86, side.yaw);
      }
      const k = (f + i) % side.n;
      const [p, q] = [side.at(k / side.n, 1.06), side.at((k + 1) / side.n, 1.06)];
      s.logs.dye(pole, 0.8).rod([p[0], y - storey, p[1]], [q[0], y, q[1]], 0.045, 0.045, 4);
    }
  }
  // Ladders from floor to floor, on the front.
  for (let f = 0; f < floors; f++) {
    const x0 = -a * 0.55 + (f % 2) * 1.5;
    const [y0, y1] = [f * storey, (f + 1) * storey + 0.5];
    for (const k of [-0.24, 0.24]) {
      s.logs.dye("#8f7455").rod([x0 + k, y0, b + 1.7], [x0 + k + 0.2, y1, b + 0.95], 0.04, 0.04, 4);
    }
    for (let r = 0; r < 7; r++) {
      const t = (r + 0.5) / 7;
      const y = y0 + (y1 - y0) * t;
      const z = b + 1.7 - 0.75 * t;
      s.logs.rod([x0 - 0.24 + 0.2 * t, y, z], [x0 + 0.24 + 0.2 * t, y, z], 0.025, 0.025, 3);
    }
  }
  crane(s, a + 2.1, -b * 0.2, top + 3.2, a);
  heap(s, -a * 0.2, b + 3.6, style);
  for (const [x, z, big] of [
    [a * 0.62, b + 2.8, 1.1],
    [a * 0.62 + 0.8, b + 3, 1],
    [a * 0.62 + 0.3, b + 3.5, 1],
  ] as const) {
    sack(s, x, z, 0, big, "#a89d84");
  }
  barrel(s, a * 0.95, b + 2.7);
  crate(s, -a * 0.95, b + 2.9, 0, 1, 0.3);
  // Somebody has to do all this.
  s.extras.folk.push(
    { at: [a * 0.25, 0, b + 2.4], yaw: Math.PI + 0.2, who: "builder", clip: "attack" },
    { at: [-a * 0.75, 0, b + 2.3], yaw: Math.PI - 0.4, who: "smith", clip: "attack" },
    { at: [a * 0.35, floors > 1 ? storey + 0.09 : 0, b + 0.5], yaw: Math.PI, who: "builder", clip: "attack" },
    { at: [a * 0.9, 0, b + 4], yaw: -2.2, who: "man", clip: "idle" },
  );
}

/** A wooden crane with a wheel, as on old pictures of cathedrals. */
function crane(s: Stuff, x: number, z: number, high: number, reach: number): void {
  const wood = "#8a6d4c";
  s.logs.dye(wood);
  s.logs.rod([x, -0.3, z], [x, high, z], 0.2, 0.15, 7);
  for (const [dx, dz] of [
    [1.3, 0.9],
    [1.3, -0.9],
    [-0.9, 1.2],
    [-0.9, -1.2],
  ] as const) {
    s.logs.rod([x + dx, -0.2, z + dz], [x, 2.6, z], 0.1, 0.08, 5);
  }
  const tip: Vec = [x - reach * 1.05, high + 1.7, z + 0.6];
  s.logs.rod([x + 1.7, high - 0.7, z - 0.2], tip, 0.14, 0.08, 6);
  s.logs.rod([x, high - 2.2, z], [x - reach * 0.55, high + 0.72, z + 0.3], 0.08, 0.07, 5);
  s.logs.dye(rope).rod(tip, [tip[0], high * 0.55, tip[2]], 0.025, 0.025, 3);
  s.logs.rod(tip, [x + 0.4, high, z], 0.02, 0.02, 3).rod([x + 0.4, high, z], [x + 1, 1.4, z], 0.02, 0.02, 3);
  s.stone.dye("#c0b5a0").box(tip[0], high * 0.55 - 0.62, tip[2], 0.9, 0.55, 0.6, 0.3);
  s.extras.wheels.push({ at: [x + 1, 1.45, z], yaw: Math.PI / 2, kind: "wheel", big: 1.35, speed: 0.35 });
}

/** Charred beams, broken boards and smoke: the siege has been here. */
export function wreck(s: Stuff, plot: Plot): void {
  const r = plot.reach * 0.62;
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + 0.5;
    const far = r * (0.75 + ((i * 5) % 4) * 0.09);
    const [x, z] = [Math.sin(a) * far, Math.cos(a) * far];
    s.logs
      .dye(i % 3 ? "#3a302a" : "#5a4636")
      .rod(
        [x, 0.1, z],
        [x + Math.cos(i * 1.7) * 2.2, 0.25 + (i % 3) * 0.5, z + Math.sin(i * 1.7) * 2.2],
        0.14,
        0.09,
        5,
      );
    s.stone.dye("#8d8374").box(x * 1.05, -0.1, z * 1.05 + 0.6, 0.7, 0.42, 0.55, i, 0.8);
  }
  s.extras.smokes.push(
    { at: [r * 0.3, 4, r * 0.2], big: 2, dark: true },
    { at: [-r * 0.45, 5, -r * 0.2], big: 2.4, dark: true },
  );
  s.extras.fires.push({ at: [r * 0.62, 0.4, r * 0.6], big: 1.1 });
  s.extras.lamps.push({ at: [r * 0.62, 0.9, r * 0.6], big: 2.6 });
}

/** A windmill on a hill over the river. In the Zone a mast with a red eye stands there instead. */
export function mill(s: Stuff, style: Style): void {
  if (style.house === "shed") {
    const r = (y: number) => 2.4 * (1 - y / 27);
    for (let k = 0; k < 4; k++) {
      const [sx, sz] = [k < 2 ? 1 : -1, k % 3 ? -1 : 1];
      s.metal.dye("#6f5a48").rod([sx * r(0), -1, sz * r(0)], [sx * r(24), 24, sz * r(24)], 0.13, 0.08, 5);
    }
    for (let y = 0; y < 24; y += 3) {
      const [p, q] = [r(y), r(y + 3)];
      for (const [ax, az, bx, bz] of [
        [1, 1, 1, -1],
        [1, -1, -1, -1],
        [-1, -1, -1, 1],
        [-1, 1, 1, 1],
      ] as const) {
        s.metal.dye("#7a6552").rod([ax * p, y, az * p], [bx * q, y + 3, bz * q], 0.05, 0.05, 4);
        s.metal.rod([ax * q, y + 3, az * q], [bx * q, y + 3, bz * q], 0.05, 0.05, 4);
      }
    }
    s.metal.rod([0, 24, 0], [0, 28, 0], 0.08, 0.04, 5);
    s.glow.dye("#ff5a3c").box(0, 27.8, 0, 0.5, 0.5, 0.5);
    s.extras.lamps.push({ at: [0, 28, 0], big: 2.2 });
    return;
  }
  octagon(s, 0, 0, 3.3, -1.5, 1.6, s.stone, "#b5aa98", false);
  const wash = style.wash[0] as string;
  octagon(
    s,
    0,
    0,
    2.9,
    1.6,
    8.4,
    style.house === "log" ? s.planks : s.plaster,
    style.house === "log" ? "#a08767" : wash,
  );
  const cap = style.roof === "slate" ? s.slate : s.shingle;
  cap.dye("#cdbfae").turned(
    0,
    8.3,
    0,
    [
      [3.5, 0],
      [2.7, 1.3],
      [1.1, 2.9],
      [0.02, 3.7],
    ],
    12,
  );
  door(s, 0, 3.28, 0, 1.3, 2.3);
  s.logs.dye("#6b543f").rod([0, 8.9, 0], [0, 9, 4], 0.22, 0.18, 7);
  s.extras.wheels.push({ at: [0, 9, 4.1], yaw: 0, kind: "sails", big: 7.4, speed: 0.42 });
  s.extras.lamps.push({ at: [0, 3, 3.6], big: 1.8 });
}
