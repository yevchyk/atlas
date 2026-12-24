import { createRng } from "@atlas/shared";
import type { Vec } from "../battle3d/shape";
import { band, chimney, cornersOf, turret } from "../battle3d/town";
import type { Maker } from "./common";
import {
  across,
  awning,
  barrel,
  brazier,
  crate,
  door,
  flagpole,
  foot,
  hay,
  lantern,
  logBox,
  pane,
  pillar,
  plastered,
  porch,
  post,
  rails,
  rect,
  roofed,
  sandbags,
  shield,
  spike,
  squareTower,
  steps,
  streetLamp,
  teeth,
  wattle,
} from "./kit";
import type { Stuff } from "./paints";

/** A cauldron over a fire: every long house has one. */
function cauldron(s: Stuff, x: number, z: number): void {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    s.logs.dye("#6b543f").rod([x + Math.cos(a) * 1.1, -0.1, z + Math.sin(a) * 1.1], [x, 2.3, z], 0.06, 0.05, 5);
  }
  s.metal.dye("#2f2c29").rod([x, 2.2, z], [x, 1.2, z], 0.02, 0.02, 3);
  s.metal.turned(
    x,
    0.55,
    z,
    [
      [0.1, 0],
      [0.5, 0.16],
      [0.62, 0.45],
      [0.56, 0.72],
      [0.62, 0.78],
      [0.5, 0.74],
      [0.01, 0.66],
    ],
    12,
  );
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    s.logs.dye("#5a4635").rod([x + Math.cos(a) * 0.7, 0.06, z + Math.sin(a) * 0.7], [x, 0.24, z], 0.07, 0.06, 5);
    s.stone.dye("#8d8372").box(x + Math.cos(a + 0.5) * 0.85, -0.05, z + Math.sin(a + 0.5) * 0.85, 0.34, 0.26, 0.28, a);
  }
  s.glow.dye("#ff7a2a").turned(x, 0.08, z, [
    [0.42, 0],
    [0.25, 0.16],
    [0.01, 0.22],
  ]);
  s.extras.fires.push({ at: [x, 0.35, z], big: 0.9 });
  s.extras.smokes.push({ at: [x, 2, z], big: 0.45 });
  s.extras.lamps.push({ at: [x, 0.8, z], big: 2.4 });
}

/** A long river boat pulled ashore. */
function boat(s: Stuff, x: number, z: number, yaw: number, long = 7): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const at = (u: number, y: number, v: number): Vec => [x + cos * u + sin * v, y, z - sin * u + cos * v];
  const n = 9;
  const line = (y: number, wide: number, reach: number, rise: number): Vec[] =>
    Array.from({ length: n * 2 }, (_, i) => {
      const right = i < n;
      const t = right ? i / (n - 1) : 1 - (i - n) / (n - 1);
      const u = (0.5 - t) * long * reach;
      const bulge = Math.sin(Math.PI * t) ** 0.6 * wide;
      return at(-u, y + (Math.abs(t - 0.5) * 2) ** 3 * rise, right ? bulge : -bulge);
    });
  s.planks.dye("#7d6248");
  s.planks.loft([line(0.1, 0.35, 0.72, 0.5), line(0.45, 0.85, 0.9, 0.7), line(1, 1.1, 1, 0.95)]);
  s.planks
    .dye("#54402e")
    .loft([line(0.98, 0.98, 0.97, 0.94), line(0.42, 0.7, 0.86, 0.7), line(0.3, 0.1, 0.7, 0.6)], true);
  for (const u of [-0.24, 0, 0.24]) s.planks.dye("#94795a").box(...at(u * long, 0.78, 0), 0.34, 0.07, 1.9, yaw);
  for (const u of [-0.3, 0.3])
    s.logs.dye("#6b543f").rod(at(u * long, 0.12, -1.3), at(u * long, 0.12, 1.3), 0.13, 0.13, 6);
}

/** Muskets leaning on a rail. */
function musketRack(s: Stuff, x: number, z: number, w: number, yaw = 0): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const at = (u: number, y: number, v: number): Vec => [x + cos * u + sin * v, y, z - sin * u + cos * v];
  s.logs.dye("#6b543f").rod(at(-w / 2, 1.1, 0), at(w / 2, 1.1, 0), 0.05, 0.05, 5);
  for (const k of [-1, 1]) s.logs.rod(at((k * w) / 2, 0, 0), at((k * w) / 2, 1.2, 0), 0.06, 0.05, 5);
  const n = Math.round(w / 0.32);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * w;
    s.logs.dye("#5a3f2a").rod(at(u, 0.05, 0.4), at(u, 0.75, 0.16), 0.045, 0.035, 4);
    s.metal.dye("#77736b").rod(at(u, 0.7, 0.18), at(u, 1.62, -0.12), 0.022, 0.018, 4);
  }
}

/** A post with holes: whoever hits three times, stays. */
function target(s: Stuff, x: number, z: number, yaw = 0): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  post(s, x, z, -0.2, 1.9, 0.16);
  s.planks.dye("#c2a67c").box(x + sin * 0.12, 0.75, z + cos * 0.12, 0.85, 1.5, 0.12, yaw);
  const disc = (r: number, out: number, color: string) => {
    s.cloth.dye(color).face(
      Array.from({ length: 12 }, (_, i) => {
        const a = -(i / 12) * Math.PI * 2;
        const u = Math.sin(a) * r;
        return [x + cos * u + sin * out, 1.5 + Math.cos(a) * r, z - sin * u + cos * out] as const;
      }),
    );
  };
  disc(0.36, 0.2, "#efe6d0");
  disc(0.24, 0.21, "#a3352a");
  disc(0.1, 0.22, "#efe6d0");
}

function cannon(s: Stuff, x: number, z: number, yaw: number): void {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const at = (u: number, y: number, v: number): Vec => [x + cos * u + sin * v, y, z - sin * u + cos * v];
  for (const k of [-1, 1]) {
    s.logs.dye("#6b4f36").rod(at(k * 0.62, 0.55, 0), at(k * 0.78, 0.55, 0), 0.56, 0.56, 12);
    s.metal.dye("#4a4742").rod(at(k * 0.6, 0.55, 0), at(k * 0.84, 0.55, 0), 0.14, 0.14, 8);
  }
  s.logs.dye("#7a5c40").rod(at(0, 0.6, 0.2), at(0, 0.12, -1.9), 0.16, 0.12, 6);
  s.metal
    .dye("#8a7448")
    .rod(at(0, 0.78, -0.6), at(0, 1.05, 1.5), 0.26, 0.17, 10)
    .rod(at(0, 1.02, 1.36), at(0, 1.05, 1.56), 0.23, 0.23, 10);
}

// ---------- Вольниця ----------

/** A long house of the Free: mud walls between logs, a thatched roof, a cauldron, boats. */
const kurin: Maker = (s, level, style) => {
  const rng = createRng(101);
  const house = (x: number, z: number, a: number, wash: string) => {
    const b = rect(x, z, a, 3);
    foot(s, b, 0.4, 0.14, "#8d8372");
    plastered(s, rng, b, 0.1, 2.9, wash, { every: 2.7, lit: 0.7, size: [0.85, 0.9] });
    for (const u of [-1, 1]) {
      for (const v of [-1, 1]) {
        for (let y = 0.3; y < 2.8; y += 0.42) {
          s.logs
            .dye("#7d6248")
            .rod([x + u * a - 0.5 * u, y, z + v * 3], [x + u * (a + 0.35), y, z + v * 3], 0.18, 0.18, 6)
            .rod([x + u * a, y + 0.2, z + v * 3 - 0.5 * v], [x + u * a, y + 0.2, z + v * 3.35], 0.18, 0.18, 6);
        }
      }
    }
    roofed(s, style, b, 2.9, 3.4, { eave: 1.05 });
    door(s, x + 0.6, z + 3.02, 0, 1.3, 2.1);
    for (const k of [-1, 1]) pillar(s, x + 0.6 + k * 1.5, z + 4.7, 0, 2.3, 0.26, null);
    s.shingle.dye("#cbb79c").face([
      [x - 1.5, 2.3, z + 5.1],
      [x + 2.7, 2.3, z + 5.1],
      [x + 2.7, 3.15, z + 2.9],
      [x - 1.5, 3.15, z + 2.9],
    ]);
    // Sabres on the wall.
    for (let i = 0; i < 4; i++) {
      const u = x - a + 1.3 + i * 0.5;
      s.metal.dye("#b7b2a6").rod([u, 2.1, z + 3.1], [u + 0.18, 1.2, z + 3.1], 0.03, 0.02, 4);
      s.metal.dye("#c39245").rod([u - 0.1, 2.12, z + 3.1], [u + 0.1, 2.08, z + 3.1], 0.03, 0.03, 4);
    }
    s.extras.smokes.push({ at: [x + 1, 6.7, z], big: 1 });
  };
  house(0, -2.4, level > 1 ? 7.4 : 6, style.wash[0] as string);
  flagpole(s, -8.4, 1.6, 7.6, style, 0, 1.1);
  cauldron(s, 4.4, 5);
  wattle(s, [-10, 3.4], [-10, -5]);
  wattle(s, [-10, 3.4], [-6.2, 5.6]);
  for (const [x, z] of [
    [2.4, 5.8],
    [5.8, 6.4],
  ] as const) {
    s.logs.dye("#8a7156").rod([x - 0.9, 0.25, z], [x + 0.9, 0.25, z], 0.26, 0.26, 7);
  }
  barrel(s, -4.4, 1.4);
  barrel(s, -5.2, 1.6);
  s.extras.folk.push({ at: [2.6, 0, 6.6], yaw: 2.4, who: "kozak", clip: "idle" });
  s.extras.folk.push({ at: [6.2, 0, 5.2], yaw: -1.6, who: "kozak", clip: "cheer" });
  if (level < 2) return;
  house(1, -10.6, 5.6, style.wash[1] as string);
  boat(s, -5.4, 7.4, 0.3, 7.6);
  musketRack(s, -2.2, 2.2, 1.8);
  s.extras.folk.push({ at: [-1, 0, 7.4], yaw: 0.4, who: "kozak", clip: "attack" });
  s.extras.folk.push({ at: [-1, 0, 9.4], yaw: Math.PI + 0.4, who: "kozak", clip: "attack" });
  if (level < 3) return;
  // A watch tower of logs with a beacon.
  logBox(s, rect(9.4, -7, 1.9, 1.9), 0, 6.2, "#94785a", 0.2);
  s.planks.dye("#94795a").box(9.4, 6.2, -7, 5.8, 0.24, 5.8);
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    post(s, 9.4 + u * 2.5, -7 + v * 2.5, 5.4, 9.2, 0.26);
    s.logs.dye("#6b543f").rod([9.4 + u * 1.9, 4.8, -7 + v * 1.9], [9.4 + u * 2.7, 6.2, -7 + v * 2.7], 0.13, 0.13, 5);
  }
  for (const k of [-1, 1]) {
    s.logs.dye("#9a8062").rod([9.4 - 2.6, 7.2, -7 + k * 2.6], [9.4 + 2.6, 7.2, -7 + k * 2.6], 0.09, 0.09, 5);
    s.logs.rod([9.4 + k * 2.6, 7.2, -7 - 2.6], [9.4 + k * 2.6, 7.2, -7 + 2.6], 0.09, 0.09, 5);
  }
  roofed(s, style, rect(9.4, -7, 2.7, 2.6), 9.2, 2.6, { hip: 2.4, eave: 0.6 });
  brazier(s, 9.4, -7, 6.4, 1.1);
  flagpole(s, 9.4, -7, 14.6, style, 0, 1.4);
  boat(s, -8.6, 10.2, 0.45, 8.4);
  streetLamp(s, 8, 3.6);
};

/** A shed with muskets and a row of targets, then a gallery to shoot from, then a tower and guns. */
const strilets: Maker = (s, level, style) => {
  const rng = createRng(103);
  const shed = (x: number, z: number, a: number) => {
    for (const u of [-1, 0, 1]) {
      pillar(s, x + u * a * 0.92, z + 2, 0, 3, 0.34, "x");
      pillar(s, x + u * a * 0.92, z - 2, 0, 3, 0.34, null);
    }
    s.planks.dye("#8f7454").box(x, 0, z - 2.1, a * 2, 2.7, 0.14);
    s.logs.dye("#7a6048").rod([x - a - 0.4, 3, z + 2], [x + a + 0.4, 3, z + 2], 0.16, 0.16, 6);
    s.logs.rod([x - a - 0.4, 3, z - 2], [x + a + 0.4, 3, z - 2], 0.16, 0.16, 6);
    roofed(s, style, rect(x, z, a, 2.2), 3.05, 2.2, { as: "shingle", eave: 0.8 });
    musketRack(s, x - a * 0.45, z - 0.6, a * 0.8);
    musketRack(s, x + a * 0.45, z - 0.6, a * 0.8);
  };
  shed(-3, -5, 5);
  for (let i = 0; i < 3 + (level > 1 ? 2 : 0); i++) target(s, 7.4, -5 + i * 2.6, -Math.PI / 2 - 0.1);
  // A bank of earth behind the targets.
  const bank: Vec[][] = [
    [
      [10.8, -0.5, 9],
      [10.8, -0.5, -8],
      [8.4, -0.5, -8],
      [8.4, -0.5, 9],
    ],
    [
      [9.9, 2, 7.6],
      [9.9, 2, -6.6],
      [9.2, 2, -6.6],
      [9.2, 2, 7.6],
    ],
  ];
  s.rock.dye("#7c6a50").loft(bank, true);
  barrel(s, -8.6, -1);
  barrel(s, -9.3, -0.2);
  barrel(s, -8.4, 0.2);
  crate(s, -7, 0.6, 0, 0.8, 0.5);
  flagpole(s, 2.8, -8, 7.5, style);
  s.extras.folk.push({ at: [-3.4, 0, 0.4], yaw: Math.PI / 2 + 0.1, who: "strilets", clip: "shoot" });
  s.extras.folk.push({ at: [-3.8, 0, 2.6], yaw: Math.PI / 2, who: "strilets", clip: "shoot" });
  streetLamp(s, -9.4, 5);
  if (level < 2) return;
  // A log gallery along the range.
  const g = rect(-3.6, 8, 6, 1.7);
  logBox(s, g, 0, 2.6, "#94785a", 0.18);
  s.planks.dye("#94795a").box(-3.6, 2.6, 8, 13.4, 0.22, 4.4);
  for (const x of [-9.8, -5.6, -1.6, 2.6]) {
    for (const z of [6, 10]) post(s, x, z, 2.7, 5.1, 0.24);
  }
  for (const z of [5.9, 10.1]) s.planks.dye("#a08a70").box(-3.6, 2.9, z, 13.2, 0.85, 0.1);
  roofed(s, style, { ...g, a: 6.4, b: 2.2 }, 5.1, 1.9, { as: "shingle", eave: 0.6 });
  s.extras.folk.push({ at: [-4.6, 2.72, 7.6], yaw: Math.PI / 2, who: "strilets", clip: "idle" });
  door(s, -3.6, 6.12, Math.PI, 1.1, 2);
  s.extras.folk.push({ at: [-3.2, 0, 4.4], yaw: Math.PI / 2, who: "strilets", clip: "shoot" });
  if (level < 3) return;
  squareTower(s, rng, -10.4, -7.6, 2.4, 0, 8.4, {
    roof: s.shingle,
    roofTone: "#dfd0ba",
    cone: 4.2,
    tip: style.metal,
    every: 2,
  });
  teeth(s, -10.4, -7.6, 8.2, 2.9, 12, "#cfc4ae", true);
  cannon(s, 4, 0.4, Math.PI / 2 - 0.1);
  cannon(s, 4, 3.4, Math.PI / 2);
  for (const [x, z] of [
    [2.2, 1.6],
    [2.5, 1.8],
    [2.3, 1.95],
  ] as const) {
    s.metal.dye("#3f3d3a").turned(x, 0, z, [
      [0.02, 0],
      [0.15, 0.08],
      [0.17, 0.17],
      [0.12, 0.28],
      [0.01, 0.33],
    ]);
  }
  brazier(s, 5.4, 8.6);
};

/** A stable without front walls, horses and hay; later a ring and a second roof. */
const steppeStable: Maker = (s, level, style) => {
  const stable = (x: number, z: number, a: number, turned = false) => {
    const b = turned ? across(x, z, a, 2.8) : rect(x, z, a, 2.8);
    const at = (u: number, v: number): readonly [number, number] => [x + b.dx * u - b.dy * v, z + b.dy * u + b.dx * v];
    const front = turned ? -1 : 1;
    for (const u of [-1, -0.34, 0.34, 1]) {
      const [px, pz] = at(u * a, front * 2.8);
      pillar(s, px, pz, 0, 2.9, 0.34, turned ? "z" : "x");
      const [qx, qz] = at(u * a, -front * 2.8);
      post(s, qx, qz, 0, 2.9, 0.26);
    }
    const [bx, bz] = at(0, -front * 2.8);
    s.planks.dye("#9a835f").box(bx, 0, bz, a * 2, 2.5, 0.16, turned ? Math.PI / 2 : 0);
    for (const u of [-1, 1]) {
      const [wx, wz] = at(u * a, 0);
      s.planks.box(wx, 0, wz, 5.6, 2.5, 0.16, turned ? 0 : Math.PI / 2);
    }
    roofed(s, style, b, 2.95, 3, { eave: 1 });
    for (const u of [-0.7, 0, 0.7]) {
      const [hx, hz] = at(u * a, -front * 1.6);
      s.thatch.dye("#e0c582").box(hx, 0, hz, 1.7, 0.7, 1, turned ? Math.PI / 2 : 0, 0.8);
    }
  };
  stable(-1.6, -4.6, 5.8);
  rails(s, [
    [-8, 0],
    [-8, 7],
    [3.4, 8.4],
    [7.6, 3.6],
    [5.6, -1],
  ]);
  s.planks.dye("#7c654d").box(-3.4, 0.35, 0.4, 2.6, 0.42, 0.7);
  for (const k of [-1, 1]) s.stone.dye("#a89d8b").box(-3.4 + k, -0.1, 0.4, 0.4, 0.5, 0.7);
  hay(s, 7.6, -6, 1.8, 3.2);
  s.extras.folk.push({ at: [-4, 0, -2.6], yaw: 0.2, who: "vershnyk", clip: "idle" });
  s.extras.folk.push({ at: [2, 0, 4.4], yaw: -1.2, who: "vershnyk", clip: "idle" });
  flagpole(s, 8.4, -1.4, 7, style);
  if (level < 2) return;
  stable(9.6, 3.4, 4.4, true);
  hay(s, 10, -7.6, 1.4, 2.5);
  hay(s, -9.6, -6.4, 1.6, 2.9);
  s.extras.folk.push({ at: [-3.4, 0, 4.6], yaw: 0.9, who: "vershnyk", clip: "walk" });
  if (level < 3) return;
  // The house of the master of horses: two storeys and carved horse heads over the ridge.
  const rng = createRng(105);
  const b = rect(-10.8, 0.4, 2.6, 2.4);
  foot(s, b, 0.6);
  plastered(s, rng, b, 0.2, 3, style.wash[0] as string, { every: 2, lit: 0.8 });
  logBox(s, { ...b, a: 2.7, b: 2.5 }, 3, 5.6);
  roofed(s, style, { ...b, a: 2.8, b: 2.6 }, 5.6, 3, { hip: 2.2, eave: 0.8 });
  for (const k of [-1, 1]) {
    s.logs.dye("#a5812f").rod([-1.6 + k * 6.2, 6, -4.6], [-1.6 + k * 7.1, 7.5, -4.6], 0.15, 0.1, 6);
    s.logs.rod([-1.6 + k * 7.1, 7.5, -4.6], [-1.6 + k * 7.7, 7.1, -4.6], 0.13, 0.07, 6);
  }
  streetLamp(s, -5.8, 8.4);
  brazier(s, 5.6, 6.8);
};

/** The great willow on its island: nobody builds it, it only grows. */
const willow: Maker = (s, level) => {
  const big = [0, 0.78, 1.02, 1.32][level] ?? 1;
  const top = 6.2 * big;
  const rng = createRng(107);
  const wood = "#6f6250";
  // A trunk twisted out of several stems.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    let last: Vec = [Math.sin(a) * 1.7 * big, -0.5, Math.cos(a) * 1.7 * big];
    let r = 0.62 * big;
    for (let k = 1; k <= 5; k++) {
      const t = k / 5;
      const turn = a + t * 1.5;
      const wide = (1.7 * (1 - t) ** 2 + 0.5) * big;
      const next: Vec = [Math.sin(turn) * wide, top * 0.62 * t, Math.cos(turn) * wide];
      s.logs.dye(wood, 0.85 + (i % 3) * 0.12).rod(last, next, r, r * 0.88, 7);
      last = next;
      r *= 0.88;
    }
    // Roots, but none before the door.
    const root = a + 0.62;
    s.logs.rod(
      [Math.sin(root) * 1.5 * big, 0.5, Math.cos(root) * 1.5 * big],
      [Math.sin(root + 0.2) * 4 * big, -0.5, Math.cos(root + 0.2) * 4 * big],
      0.42 * big,
      0.12,
      6,
    );
  }
  const boughs = 9 + level * 2;
  for (let i = 0; i < boughs; i++) {
    const a = (i / boughs) * Math.PI * 2 + rng.next() * 0.4;
    const reach = (3.1 + rng.next() * 2.4) * big;
    const from: Vec = [Math.sin(a) * 0.6 * big, top * (0.5 + rng.next() * 0.14), Math.cos(a) * 0.6 * big];
    const knee: Vec = [Math.sin(a) * reach * 0.55, top * (0.98 + rng.next() * 0.22), Math.cos(a) * reach * 0.55];
    const end: Vec = [Math.sin(a + 0.16) * reach, top * (0.86 + rng.next() * 0.2), Math.cos(a + 0.16) * reach];
    s.logs
      .dye(wood)
      .rod(from, knee, 0.34 * big, 0.2 * big, 6)
      .rod(knee, end, 0.2 * big, 0.06, 5);
    for (let k = 0; k < 6; k++) {
      const t = 0.15 + k * 0.17;
      const p: Vec = [
        knee[0] + (end[0] - knee[0]) * t + (rng.next() - 0.5) * 1.7 * big,
        knee[1] + (end[1] - knee[1]) * t + (0.9 - 1.3 * t + rng.next() * 0.7) * big,
        knee[2] + (end[2] - knee[2]) * t + (rng.next() - 0.5) * 1.7 * big,
      ];
      s.extras.strands.push({ at: p, long: (1.5 + rng.next() * 3.1 + t * 0.9) * big });
    }
    // The top of the crown is round.
    for (let k = 0; k < 3; k++) {
      const far = reach * (0.08 + k * 0.16);
      const p: Vec = [Math.sin(a + k) * far, top * (1.34 - k * 0.06) + rng.next() * 0.5, Math.cos(a + k) * far];
      s.extras.strands.push({ at: p, long: (1.6 + rng.next() * 1.3) * big });
    }
    if (i % 3 === 0) {
      // Red ribbons: every one is a wish.
      s.cloth.dye("#a5302a").box(end[0], end[1] - 1.5, end[2], 0.07, 1.5, 0.02, a);
    }
    if (i % 2 === 0) {
      const y = end[1] - 1.1 - rng.next();
      s.glow.dye("#ffd27a").turned(end[0] * 0.8, y, end[2] * 0.8, [
        [0.02, 0],
        [0.13, 0.12],
        [0.02, 0.26],
      ]);
      s.logs
        .dye(wood)
        .rod([end[0] * 0.8, y + 0.2, end[2] * 0.8], [end[0] * 0.8, end[1] + 0.2, end[2] * 0.8], 0.012, 0.012, 3);
      s.extras.lamps.push({ at: [end[0] * 0.8, y + 0.1, end[2] * 0.8], big: 1.1 });
    }
  }
  // A door between the roots.
  s.glow.dye("#ffb45c").box(0, 0, 1.72 * big, 0.8 * big, 1.45 * big, 0.08);
  s.logs.dye("#54402e");
  for (const k of [-1, 1])
    s.logs.rod([k * 0.5 * big, -0.2, 1.8 * big], [k * 0.36 * big, 1.6 * big, 1.7 * big], 0.12, 0.1, 6);
  s.logs.rod([-0.55 * big, 1.6 * big, 1.74 * big], [0.55 * big, 1.6 * big, 1.74 * big], 0.12, 0.12, 6);
  s.extras.lamps.push({ at: [0, 1, 2.3 * big], big: 2.6 });
  // Stepping stones to the shore.
  for (let i = 0; i < 6; i++) {
    s.rock.dye("#a9a598").turned(
      0.5 + Math.sin(i * 1.7) * 0.6,
      -1.1,
      5.4 + i * 1.35,
      [
        [0.8, 0],
        [0.62, 0.62],
        [0.01, 0.68],
      ],
      8,
    );
  }
  s.extras.folk.push({ at: [2.2, 0.2, 2.8], yaw: 0.4, who: "mavka", clip: "idle" });
  if (level < 2) return;
  for (let i = 0; i < level + 2; i++) {
    const a = i * 1.55 + 0.9;
    const [x, z] = [Math.sin(a) * 4.4, Math.cos(a) * 4.4];
    s.rock.dye("#a3a394").box(x, -0.7, z, 0.9, 2.3 + (i % 2) * 0.5, 0.55, a, 0.7);
    s.glow.dye("#8dffd0", 0.9).box(x + Math.sin(a) * 0.3, 0.5, z + Math.cos(a) * 0.3, 0.12, 0.6, 0.05, a);
    s.extras.lamps.push({ at: [x + Math.sin(a) * 0.5, 0.8, z + Math.cos(a) * 0.5], big: 1 });
  }
  s.extras.folk.push({ at: [-2.4, 0.2, 2.4], yaw: -0.5, who: "mavka", clip: "cheer" });
};

// ---------- Князівство ----------

/** The hall of the prince's men: logs on stone under a steep roof, shields by seniority. */
const hrydnytsia: Maker = (s, level, style) => {
  const rng = createRng(111);
  const b = rect(0, -2, 7.4, 3.8);
  plastered(s, rng, b, -0.2, 1.9, "#cfc6b4", { shape: s.stone, every: 0 });
  band(s.stone.dye("#a89d8b"), cornersOf(b), 0, 0.5, 0.25);
  logBox(s, { ...b, a: 7.3, b: 3.7 }, 1.9, 4.2, "#7c6148", 0.2);
  for (const x of [-5.6, -3.4, 3.4, 5.6]) pane(s, x, 2.5, 1.95, 0, 0.6, 1, true);
  roofed(s, style, b, 4.2, 6.4, { as: "slate", eave: 1, gable: "#7c6148" });
  door(s, 0, 1.85, 0, 2, 2.6);
  porch(s, 0, 1.8, 3.4, 2, 2.9, s.slate, "#ffffff");
  steps(s, 0, 4, 4, 2);
  for (let i = 0; i < 6; i++) {
    const x = (i < 3 ? -6.4 + i * 1.3 : 3.8 + (i - 3) * 1.3) as number;
    shield(s, x, 1.35, 2.02, 0, i % 2 ? style.cloth : style.cloth2, style.metal, 0.46, 1.5);
  }
  brazier(s, -2.8, 5.2);
  brazier(s, 2.8, 5.2);
  for (const k of [-1, 1]) spike(s, k * 7.9, 10.4, -2, style.metal);
  chimney(s, rng, -3, -2.4, 8, 3.2, 0);
  s.extras.smokes.push({ at: [-3, 11.6, -2.4], big: 1 });
  s.extras.folk.push({ at: [-1.6, 0, 6.2], yaw: 0, who: "druzhynnyk", clip: "idle" });
  s.extras.folk.push({ at: [1.6, 0, 6.2], yaw: 0, who: "druzhynnyk", clip: "idle" });
  if (level < 2) return;
  // Side aisles under lower roofs, banners along the way.
  for (const k of [-1, 1]) {
    const wing = across(k * 9.8, -1.4, 5, 2.5);
    plastered(s, rng, wing, -0.2, 3.4, "#d8d0c0", { shape: s.stone, every: 2.4, lit: 0.6 });
    roofed(s, style, wing, 3.4, 3.6, { as: "slate", eave: 0.7, gable: "#7c6148" });
    flagpole(s, k * 5.6, 8.4, 7.4, style);
  }
  s.extras.folk.push({ at: [-5, 0, 6.4], yaw: 1.3, who: "druzhynnyk", clip: "attack" });
  s.extras.folk.push({ at: [-3, 0, 6.9], yaw: -1.9, who: "druzhynnyk", clip: "attack" });
  if (level < 3) return;
  turret(s, s.slate, -8.6, -7, 0, 11, 2.2, 7.5, "#e6e0d2");
  turret(s, s.slate, 8.6, -7, 0, 13, 2.2, 7.5, "#e6e0d2");
  // A second roof over the first one, with a row of windows in between.
  const up = rect(0, -2, 5.6, 1.5);
  plastered(s, rng, up, 8.4, 11.2, "#d8c49c", { shape: s.timber, every: 1.8, lit: 1, size: [0.7, 0.9] });
  roofed(s, style, up, 11.2, 3, { as: "slate", eave: 0.7 });
  for (const k of [-1, 1]) spike(s, k * 5.9, 14, -2, style.metal, 1.2);
};

/** A covered walk on a stone wall, then towers at its ends, then a second floor. */
const archers: Maker = (s, level, style) => {
  const rng = createRng(113);
  const wall = rect(0, -4, 8.4, 1.9);
  plastered(s, rng, wall, -0.4, 2.7, "#c9c0ae", { shape: s.stone, every: 0 });
  band(s.stone.dye("#a89d8b"), cornersOf(wall), 0, 0.6, 0.2);
  const deck = (y: number, a: number) => {
    s.planks.dye("#8a7156").box(0, y, -4, a * 2 + 0.8, 0.24, 4.7);
    for (let i = 0; i <= 5; i++) {
      const x = (i / 5 - 0.5) * 2 * a;
      for (const z of [-2, -6]) {
        post(s, x, z, y, y + 2.6, 0.28);
        if (z < -5) continue;
        for (const k of [-1, 1]) s.logs.dye("#7a6048").rod([x, y + 1.8, z], [x + k * 0.7, y + 2.55, z], 0.08, 0.08, 5);
      }
    }
    s.planks.dye("#6d5540").box(0, y + 0.3, -1.95, a * 2, 0.75, 0.1);
    s.planks.dye("#7c6148").box(0, y + 0.2, -6.05, a * 2, 2.3, 0.12);
    for (let i = 0; i < 6; i++) {
      barrel(s, (i / 5 - 0.5) * a * 1.7, -5.2, y + 0.24, 0.28, 0.7);
      for (let k = 0; k < 5; k++) {
        const [u, v] = [(i / 5 - 0.5) * a * 1.7 + Math.cos(k * 2.4) * 0.14, -5.2 + Math.sin(k * 2.4) * 0.14];
        s.logs.dye("#d9cdb0").rod([u, y + 0.6, v], [u + Math.cos(k * 2.4) * 0.1, y + 1.35, v], 0.02, 0.02, 3);
      }
    }
  };
  deck(2.7, 7.6);
  s.extras.folk.push({ at: [-3, 2.95, -3], yaw: 0, who: "luchnytsia", clip: "idle" });
  s.extras.folk.push({ at: [2, 2.95, -3], yaw: 0.1, who: "luchnytsia", clip: "shoot" });
  // Stairs along the wall.
  for (let i = 0; i < 9; i++) s.planks.dye("#94795a").box(-6.6 + i * 0.5, 0.3 * i, -1.2, 0.56, 0.12, 1.5);
  s.logs.dye("#6b543f").rod([-6.8, 0.9, -0.5], [-2.2, 3.7, -0.5], 0.06, 0.06, 5);
  for (let i = 0; i < 3; i++) target(s, -4 + i * 4, 9.4, Math.PI);
  s.cloth.dye(style.cloth).box(3, 1.7, -2.02, 1.4, 1.5, 0.04);
  s.extras.folk.push({ at: [0.4, 0, 1.4], yaw: 0, who: "luchnytsia", clip: "shoot" });
  if (level < 3) roofed(s, style, rect(0, -4, 7.8, 2.4), 5.35, 2.6, { as: "slate", eave: 0.8 });
  if (level < 2) return;
  turret(s, s.slate, -9.8, -4.2, 0, 8.6, 2.2, 6, "#e6e0d2");
  s.extras.folk.push({ at: [4.2, 0, 1], yaw: 0, who: "luchnytsia", clip: "shoot" });
  brazier(s, -7.4, 2.4);
  flagpole(s, 6.8, 2.6, 8, style);
  if (level < 3) return;
  deck(5.4, 6.6);
  roofed(s, style, rect(0, -4, 6.8, 2.4), 8.05, 3.2, { as: "slate", eave: 0.9 });
  turret(s, s.slate, 9.8, -4.2, 0, 11, 2.4, 7.4, "#e6e0d2");
  s.extras.folk.push({ at: [0, 5.65, -3], yaw: 0, who: "luchnytsia", clip: "idle" });
};

/** Stone arches: a smithy that works all night and stalls of heavy horses. */
const princeStable: Maker = (s, level, style) => {
  const rng = createRng(115);
  const arch = (x: number, z: number, yaw: number, w: number, fire: boolean) => {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const at = (u: number, y: number, out: number): Vec => [x + cos * u + sin * out, y, z - sin * u + cos * out];
    const n = 9;
    const line = (r: number, high: number): Vec[] =>
      Array.from({ length: n }, (_, i) => {
        const a = (i / (n - 1)) * Math.PI;
        return at(-Math.cos(a) * r, high + Math.sin(a) * r, 0.07);
      });
    const [inside, outside] = [line(w / 2, 1.4), line(w / 2 + 0.36, 1.4)];
    const dark = fire ? s.glow.dye("#b85a1e") : s.planks.dye("#241c16");
    dark.face([at(-w / 2, 0, 0.05), at(w / 2, 0, 0.05), ...[...inside].reverse().map((p) => p)]);
    s.stone.dye("#ddd6c6");
    for (let i = 0; i + 1 < n; i++) {
      s.stone.face([inside[i + 1] as Vec, inside[i] as Vec, outside[i] as Vec, outside[i + 1] as Vec].reverse());
    }
    for (const k of [-1, 1]) s.stone.box(...at(k * (w / 2 + 0.18), 0, 0), 0.38, 1.45, 0.22, yaw);
  };
  const b = rect(0, -3, 7, 3.4);
  plastered(s, rng, b, -0.3, 3.7, "#cfc6b4", { shape: s.stone, every: 0 });
  band(s.stone.dye("#a89d8b"), cornersOf(b), 0, 0.6, 0.18);
  roofed(s, style, b, 3.7, 3, { as: "slate", eave: 0.9, hip: 2.6 });
  arch(-4.4, 0.4, 0, 2.3, true);
  arch(0, 0.4, 0, 2.3, false);
  arch(4.4, 0.4, 0, 2.3, false);
  s.extras.fires.push({ at: [-4.4, 0.6, 0.6], big: 0.8 });
  s.extras.lamps.push({ at: [-4.4, 1.2, 1.2], big: 2.8 });
  s.metal.dye("#6d6d6e").box(-4.6, 0.55, 2.8, 0.9, 0.32, 0.36);
  s.logs.dye("#7a6048").box(-4.6, 0, 2.8, 0.5, 0.55, 0.5);
  s.extras.folk.push({ at: [-4.6, 0, 3.8], yaw: Math.PI, who: "smith", clip: "attack" });
  s.extras.folk.push({ at: [1.4, 0, 3.4], yaw: 0.5, who: "vytiaz", clip: "idle" });
  chimney(s, rng, -4.8, -4, 4.8, 3.6, 0);
  s.extras.smokes.push({ at: [-4.8, 9, -4], big: 1.4 });
  rails(s, [
    [2.6, 6.4],
    [8.4, 7.6],
    [10.4, 2.4],
  ]);
  flagpole(s, -8.6, 2.6, 7.6, style);
  if (level < 2) return;
  const wing = across(9.2, -2.6, 4.6, 2.8);
  plastered(s, rng, wing, -0.3, 3.7, "#cfc6b4", { shape: s.stone, every: 0 });
  roofed(s, style, wing, 3.7, 2.8, { as: "slate", eave: 0.8, hip: 2 });
  arch(6.4, 1, -Math.PI / 2, 2, false);
  s.extras.folk.push({ at: [6.6, 0, 5], yaw: -0.9, who: "vytiaz", clip: "idle" });
  hay(s, -9.4, -4.4, 1.6, 2.8);
  lantern(s, 2.2, 2.6, 0.7);
  if (level < 3) return;
  squareTower(s, rng, -8.8, -6, 2.3, 0, 10, { roof: s.slate, cone: 5, tip: style.metal, stone: "#e6e0d2", every: 2 });
  // A gilded horse on the ridge shows the wind.
  s.metal.dye(style.metal);
  s.metal
    .rod([0, 6.7, -3], [0, 8.4, -3], 0.06, 0.05, 5)
    .rod([-0.7, 8.6, -3], [0.6, 8.7, -3], 0.24, 0.2, 7)
    .rod([0.55, 8.75, -3], [0.95, 9.35, -3], 0.17, 0.11, 6)
    .rod([0.9, 9.35, -3], [1.3, 9.15, -3], 0.11, 0.07, 6)
    .rod([-0.6, 8.6, -3], [-0.95, 7.9, -3], 0.07, 0.05, 5)
    .rod([0.5, 8.6, -3], [0.95, 8.1, -3], 0.07, 0.05, 5)
    .rod([-0.7, 8.7, -3], [-1.2, 8.3, -3], 0.08, 0.03, 5);
  brazier(s, -2.2, 3.4);
};

/** The highest roof of the town: a tower whose doors open outwards into the sky. */
const falcons: Maker = (s, level, style) => {
  const pale = "#d9d2c2";
  const tall = [0, 11, 15, 19][level] ?? 11;
  // The rock it grows from.
  s.rock.dye("#d5cdbc").turned(
    0,
    -1,
    0,
    [
      [7.6, 0],
      [6.4, 1.6],
      [4.6, 2.3],
      [4.3, 3.1],
      [0.01, 3.2],
    ],
    11,
  );
  turret(s, s.slate, 0, 0, 1.8, tall, 2.7, 6.5, pale);
  for (let i = 0; i < 7; i++) {
    const a = 0.2 + i * 0.22;
    s.stone.dye("#b5aa98").box(Math.sin(a) * 6.6, -0.4 + i * 0.36, Math.cos(a) * 6.6, 1.7, 0.6, 1.2, a);
  }
  door(s, 0.2, 2.9, 0.05, 1.1, 2, 2.1);
  const perch = (y: number, a: number, long: number) => {
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    s.logs
      .dye("#7a6048")
      .rod([sin * 2.4, y, cos * 2.4], [sin * (2.6 + long), y + 0.15, cos * (2.6 + long)], 0.13, 0.08, 6);
    s.logs.rod(
      [sin * 2.6, y - 1.1, cos * 2.6],
      [sin * (2.6 + long * 0.55), y, cos * (2.6 + long * 0.55)],
      0.07,
      0.07,
      5,
    );
    for (const t of [0.5, 0.8]) {
      const [x, z] = [sin * (2.6 + long * t), cos * (2.6 + long * t)];
      // A falcon at rest.
      s.cloth.dye("#5b4a3a").turned(x, y + 0.14, z, [
        [0.05, 0],
        [0.17, 0.16],
        [0.15, 0.36],
        [0.09, 0.46],
        [0.11, 0.55],
        [0.01, 0.66],
      ]);
    }
  };
  perch(tall - 2.6, 0.7, 3);
  if (level > 1) {
    s.stone.dye("#c4baa6").turned(
      0,
      tall * 0.6,
      0,
      [
        [2.7, 0],
        [3.9, 0.7],
        [3.9, 1],
        [3.7, 1],
        [2.6, 0.98],
      ],
      14,
    );
    teeth(s, 0, 0, tall * 0.6 + 1, 3.65, 10, pale);
    perch(tall - 4.4, 3.6, 3.4);
    turret(s, s.slate, 4.8, -2.6, 0, tall * 0.55, 1.6, 4.6, pale);
  }
  if (level > 2) {
    turret(s, s.slate, -5.2, -1.4, 0, tall * 0.74, 1.8, 5.4, pale);
    // A bridge between the towers.
    const y = tall * 0.56;
    s.planks.dye("#94795a").box(-2.6, y, -0.7, 3.2, 0.22, 1.4, 0.26);
    for (const k of [-0.65, 0.65])
      s.logs.dye("#6b543f").rod([-4, y + 0.95, -1.1 + k], [-1.4, y + 0.95, -0.4 + k], 0.05, 0.05, 5);
    perch(tall - 3.4, 2.2, 3.6);
  }
  flagpole(s, 6.4, 5.4, 6.5, style);
  s.extras.folk.push({ at: [3.4, 0.1, 6.6], yaw: 0.4, who: "litavytsia", clip: "idle" });
};

// ---------- Зона ----------

/** A cellar without an address, then a bunker with a mast, then a yard of containers. */
const den: Maker = (s, level, style) => {
  // A mound grown over with grass.
  const ring = (k: number, y: number): Vec[] =>
    Array.from({ length: 14 }, (_, i) => {
      const a = (i / 14) * Math.PI * 2;
      const wave = 1 + Math.sin(i * 2.3) * 0.06;
      return [Math.sin(a) * 6.6 * k * wave, y, -3.4 + Math.cos(a) * 4.6 * k * wave];
    });
  s.leaves.dye("#6d7142").loft([ring(1, -0.6), ring(0.94, 0.9), ring(0.72, 2.3), ring(0.36, 3), ring(0.05, 3.1)], true);
  s.concrete.dye("#a9a799").box(0, -0.2, 0.6, 4.2, 3, 1.4).box(0, 2.8, 0.7, 4.8, 0.4, 1.9);
  s.glow.dye("#7a5a24").box(0, 0, 1.28, 1.6, 2.2, 0.08);
  s.rust.dye("#c8a890").box(1.35, 0, 1.95, 0.12, 2.25, 1.6, -0.5);
  lantern(s, 0, 2.35, 1.6);
  sandbags(s, [-5.4, 2.4], [-1.6, 3.2], 4);
  sandbags(s, [2, 3.6], [5.6, 2.2], 4);
  // A sheet of tarpaulin on poles.
  for (const [x, z, y] of [
    [-3, 4.8, 2.5],
    [3, 4.8, 2.3],
  ] as const)
    post(s, x, z, -0.2, y, 0.13, "#6b543f");
  s.cloth.dye("#7b7a55").face([
    [-3.2, 2.45, 5],
    [0, 2.05, 5.1],
    [3.2, 2.3, 5],
    [2.4, 3.2, 0.8],
    [-2.4, 3.2, 0.8],
  ]);
  cauldron(s, -6.4, 6);
  crate(s, 5.6, 5, 0, 1, 0.4);
  crate(s, 6.6, 4.4, 0, 0.85, 0.1);
  crate(s, 6, 4.7, 0.88, 0.7, 0.8);
  s.extras.folk.push({ at: [-4.6, 0, 6.6], yaw: -1.6, who: "stalker", clip: "idle" });
  s.extras.folk.push({ at: [2.4, 0, 6], yaw: 0.2, who: "stalker", clip: "idle" });
  if (level < 2) return;
  const box = (x: number, z: number, y: number, yaw: number, color: string) => {
    s.rust.dye(color).box(x, y, z, 6, 2.5, 2.4, yaw);
    s.metal
      .dye("#5b564e")
      .box(x, y + 2.42, z, 6.1, 0.12, 2.5, yaw)
      .box(x, y, z, 6.1, 0.12, 2.5, yaw);
  };
  box(-9, -2.6, 0, Math.PI / 2 - 0.1, "#b8c0b0");
  box(8.8, -3, 0, Math.PI / 2 + 0.08, "#d09a78");
  s.metal.dye("#7d786c").rod([-2.6, 2.6, -4.4], [-2.6, 12, -4.4], 0.12, 0.05, 6);
  for (const [x, z] of [
    [-6, -6.4],
    [0.4, -7],
    [-2.4, -0.8],
  ] as const)
    s.metal.rod([x, 0.4, z], [-2.6, 10, -4.4], 0.025, 0.025, 3);
  for (const y of [8, 9.4, 10.8]) s.metal.rod([-3.6, y, -4.4], [-1.6, y, -4.4], 0.04, 0.04, 4);
  s.glow.dye("#ff4a30").turned(-2.6, 12, -4.4, [
    [0.14, 0],
    [0.16, 0.16],
    [0.02, 0.3],
  ]);
  s.extras.lamps.push({ at: [-2.6, 12.1, -4.4], big: 1.2 });
  flagpole(s, 6.4, 1, 7, style);
  if (level < 3) return;
  box(8.4, -3.2, 2.55, Math.PI / 2 - 0.3, "#9aa88c");
  // A tower of floodlights.
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    s.metal.dye("#6b655a").rod([-9 + u * 1.5, 0, 5 + v * 1.5], [-9 + u * 0.9, 9.4, 5 + v * 0.9], 0.11, 0.09, 5);
    s.metal.rod([-9 + u * 1.4, 1.5, 5 + v * 1.4], [-9 + v * 1.2, 5, 5 - u * 1.2], 0.05, 0.05, 4);
  }
  s.planks.dye("#7c6b55").box(-9, 9.3, 5, 3, 0.2, 3);
  s.rust.dye("#c8b8a4").box(-9, 11.6, 5, 3.4, 0.12, 3.4);
  for (const [u, v] of [
    [-1, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
  ] as const)
    s.metal.dye("#6b655a").rod([-9 + u * 1.3, 9.4, 5 + v * 1.3], [-9 + u * 1.3, 11.6, 5 + v * 1.3], 0.06, 0.06, 4);
  s.glow.dye("#fff0c0").box(-9, 9.9, 6.6, 1, 0.6, 0.24).box(-7.4, 9.9, 5, 0.24, 0.6, 1);
  s.extras.lamps.push({ at: [-9, 10.2, 6.9], big: 3.4 }, { at: [-7.1, 10.2, 5], big: 3 });
  s.extras.folk.push({ at: [-9, 9.5, 5.6], yaw: 0.3, who: "stalker", clip: "idle" });
  s.extras.folk.push({ at: [4, 0, 7.4], yaw: -0.8, who: "stalker", clip: "idle" });
};

/** Kennels out of old doors and nets, then a run, then a water tower with a cage. */
const dogs: Maker = (s, level, style) => {
  const row = (x: number, z: number, n: number, yaw: number) => {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const at = (u: number, y: number, v: number): Vec => [x + cos * u + sin * v, y, z - sin * u + cos * v];
    const w = 2.6;
    const long = n * w;
    s.concrete.dye("#8f8c80").box(...at(0, -0.3, 0), long + 1, 0.42, 4.2, yaw);
    s.rust.dye("#c49a80").box(...at(0, 0, -1.7), long, 2.4, 0.14, yaw);
    for (let i = 0; i <= n; i++) {
      const u = (i / n - 0.5) * long;
      s.rust.dye("#a98a74").box(...at(u, 0, 0), 0.12, 2.5, 3.4, yaw);
      s.metal.dye("#5b564e").rod(at(u, 0, 1.75), at(u, 2.9, 1.75), 0.08, 0.08, 5);
    }
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n - 0.5) * long;
      s.rust.dye(["#9fb0a4", "#c9a184", "#a8a48c"][i % 3] as string).box(...at(u - 0.62, 0, 1.75), 1.1, 1.9, 0.1, yaw);
      s.planks.dye("#1f1915").box(...at(u + 0.6, 0, 1.72), 1, 1.25, 0.06, yaw);
      for (let k = 0; k < 5; k++)
        s.metal.dye("#6b655a").rod(at(u + 0.15 + k * 0.22, 0, 1.8), at(u + 0.15 + k * 0.22, 1.9, 1.8), 0.02, 0.02, 3);
    }
    s.rust
      .dye("#d8b8a0")
      .face([
        at(-long / 2 - 0.5, 2.35, 2.5),
        at(long / 2 + 0.5, 2.35, 2.5),
        at(long / 2 + 0.5, 3.3, -2.1),
        at(-long / 2 - 0.5, 3.3, -2.1),
      ]);
    s.rust
      .dye("#8a6f60")
      .face([
        at(-long / 2 - 0.5, 3.24, -2.1),
        at(long / 2 + 0.5, 3.24, -2.1),
        at(long / 2 + 0.5, 2.29, 2.5),
        at(-long / 2 - 0.5, 2.29, 2.5),
      ]);
  };
  row(0, -5, 5, 0);
  for (const x of [-3, 3]) {
    post(s, x, 2, -0.2, 1, 0.16, "#5b564e");
    s.metal.dye("#6b655a").rod([x, 0.8, 2], [x * 0.4, 0.05, 2.6], 0.03, 0.03, 4);
  }
  s.metal.dye("#8b8678").turned(0, 0, 3, [
    [0.24, 0],
    [0.36, 0.2],
    [0.3, 0.18],
    [0.01, 0.1],
  ]);
  s.extras.folk.push({ at: [-1.6, 0, 1.2], yaw: 0.5, who: "pes", clip: "idle" });
  s.extras.folk.push({ at: [2.4, 0, 3.6], yaw: -1, who: "pes", clip: "idle" });
  s.extras.folk.push({ at: [5.8, 0, 3], yaw: -1.4, who: "stalker", clip: "idle" });
  sandbags(s, [-8, 5.4], [-4, 7.2], 3);
  streetLamp(s, 7.6, 1.4);
  barrel(s, -7.2, 0, 0, 0.42, 1.05);
  barrel(s, -8, 0.8, 0, 0.42, 1.05);
  if (level < 2) return;
  row(-9.4, -0.6, 3, Math.PI / 2);
  // A run behind a net.
  for (let i = 0; i <= 6; i++) {
    const x = 4 + i * 1.3;
    s.metal.dye("#6b655a").rod([x, -0.2, 8 - i * 0.5], [x, 2.2, 8 - i * 0.5], 0.05, 0.05, 4);
    if (i < 6)
      for (const y of [0.4, 1, 1.6, 2.1])
        s.metal.rod([x, y, 8 - i * 0.5], [x + 1.3, y, 7.5 - i * 0.5], 0.018, 0.018, 3);
  }
  s.extras.folk.push({ at: [6.6, 0, 5.2], yaw: -0.4, who: "pes", clip: "walk" });
  flagpole(s, -5, 4.6, 6.6, style);
  if (level < 3) return;
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    s.metal.dye("#6b655a").rod([8.6 + u * 2, 0, -6 + v * 2], [8.6 + u * 1.5, 7, -6 + v * 1.5], 0.14, 0.12, 5);
  s.rust.dye("#cda890").turned(
    8.6,
    6.9,
    -6,
    [
      [0.3, 0],
      [2.3, 0.3],
      [2.4, 3.6],
      [2.6, 3.7],
      [0.1, 5],
    ],
    14,
  );
  awning(s, 1, -1, 4, 2.4, 2.4, ["#7b7a55", "#6c6c4a"]);
  s.extras.folk.push({ at: [0, 0, -0.4], yaw: 0.2, who: "vepr", clip: "idle" });
};

export const nationMakers: Record<string, Maker> = {
  kurin,
  "strilets-yard": strilets,
  "steppe-stable": steppeStable,
  "mavka-grove": willow,
  hrydnytsia,
  "archer-gallery": archers,
  "prince-stable": princeStable,
  "falcon-tower": falcons,
  "stalker-den": den,
  "dog-yard": dogs,
};
