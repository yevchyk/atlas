import { createRng } from "@atlas/shared";
import type { Vec } from "../battle3d/shape";
import { band, cornersOf, turret } from "../battle3d/town";
import { barrel, brazier, flagpole, lantern, logBox, octagon, pear, plastered, post, rect, roofed, teeth } from "./kit";
import { type Land, wallLine } from "./land";
import type { Stuff } from "./paints";
import { bridge, gate, heights, type Point, type Style } from "./plan";
import { checkpoint, mast, slabs } from "./zona";

/** The line of the walls has this many corners; the first one is the gate. */
const corners = 22;
/** Towers stand at these corners. */
const towers = new Set([2, 5, 8, 11, 14, 17, 20]);

const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Logs with sharpened ends side by side, a walk behind them. */
function palisade(s: Stuff, land: Land, a: Point, b: Point, seed: number): void {
  const rng = createRng(seed);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.round(long / 0.62);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const y = land.heightAt(x, z);
    const high = 3.5 + rng.next() * 0.4;
    s.logs.dye("#8d745a", 0.82 + rng.next() * 0.3).turned(
      x,
      y,
      z,
      [
        [0.34, -0.8],
        [0.31, high],
        [0.02, high + 0.6],
      ],
      6,
    );
  }
  rail(s, land, a, b, 1.2, 0.4);
  rail(s, land, a, b, 2.8, 0.4);
}

/** A beam along a piece of the wall, following the ground. */
function rail(s: Stuff, land: Land, a: Point, b: Point, up: number, inside: number): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, nz] = [(-(b[1] - a[1]) / long) * inside, ((b[0] - a[0]) / long) * inside];
  s.logs
    .dye("#6d5740")
    .rod(
      [a[0] + nx, land.heightAt(...a) + up, a[1] + nz],
      [b[0] + nx, land.heightAt(...b) + up, b[1] + nz],
      0.12,
      0.12,
      5,
    );
}

/** A wall of stone: a foot in the rock, teeth, and a wooden gallery over the river on the last level. */
function curtain(
  s: Stuff,
  land: Land,
  a: Point,
  b: Point,
  high: number,
  tone: string,
  shape: "stone" | "concrete",
  hoard: boolean,
): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const pieces = Math.max(1, Math.round(long / 5));
  const [dx, dz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const yaw = Math.atan2(-dz, dx);
  // Outwards: the line goes round the hill with the clock as seen from above.
  const [ox, oz] = [dz, -dx];
  for (let i = 0; i < pieces; i++) {
    const [t0, t1] = [i / pieces, (i + 1) / pieces];
    const [x, z] = [a[0] + (b[0] - a[0]) * ((t0 + t1) / 2), a[1] + (b[1] - a[1]) * ((t0 + t1) / 2)];
    const w = long / pieces + 0.05;
    const y = land.heightAt(x, z);
    const outside = Math.min(land.heightAt(x + ox * 2.4, z + oz * 2.4), y);
    const wall = s[shape];
    wall.dye(tone, 0.88).box(x + ox * 0.35, outside - 1.4, z + oz * 0.35, w, y - outside + 2.4, 2.7, yaw, 0.94);
    wall.dye(tone).box(x, y - 0.5, z, w, high + 0.5, 1.8, yaw);
    wall.dye(tone, 0.92).box(x + ox * 0.95, y + high - 0.45, z + oz * 0.95, w, 0.35, 0.4, yaw);
    if (hoard) {
      s.planks.dye("#8a7156").box(x + ox * 0.9, y + high, z + oz * 0.9, w, 1.7, 1.9, yaw);
      const [px, pz] = [x + ox * 0.6, z + oz * 0.6];
      const at = (u: number, v: number, h: number): Vec => [px + dx * u + ox * v, y + high + h, pz + dz * u + oz * v];
      const roof = shape === "concrete" ? s.rust.dye("#c8b8a4") : s.shingle.dye("#cbb79c");
      const e = w / 2 + 0.05;
      roof.face([at(-e, 1.9, 1.55), at(e, 1.9, 1.55), at(e, 0, 2.75), at(-e, 0, 2.75)].reverse());
      roof.face([at(e, -1.6, 1.55), at(-e, -1.6, 1.55), at(-e, 0, 2.75), at(e, 0, 2.75)].reverse());
      for (const u of [-0.28, 0.28]) {
        s.planks
          .dye("#241c16")
          .box(x + dx * u * w + ox * 1.86, y + high + 0.75, z + dz * u * w + oz * 1.86, 0.7, 0.34, 0.06, yaw);
      }
    } else {
      const n = Math.max(2, Math.round(w / 1.5));
      for (let k = 0; k < n; k++) {
        const u = ((k + 0.5) / n - 0.5) * w;
        wall.dye(tone).box(x + dx * u + ox * 0.65, y + high, z + dz * u + oz * 0.65, 0.85, 0.85, 0.5, yaw);
      }
    }
  }
}

function tower(s: Stuff, land: Land, at: Point, level: number, style: Style, i: number): void {
  const [x, z] = at;
  const y = land.heightAt(x, z);
  const zona = style.house === "shed";
  const stone = style.house === "log" ? "#e2dccd" : "#cdc1aa";
  if (level < 2 && zona) mast(s, x, y, z);
  else if (level < 2) {
    // Logs, a platform for shooters and a hat of shingles.
    const b = rect(x, z, 1.7, 1.7);
    s.stone.dye("#a2978a").box(x, y - 1.6, z, 4.2, 2.4, 4.2, 0, 0.9);
    logBox(s, b, y + 0.6, y + 5.4, "#94785a", 0.2);
    s.planks.dye("#94795a").box(x, y + 5.4, z, 4.8, 0.22, 4.8);
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      post(s, x + u * 2.1, z + v * 2.1, y + 5.4, y + 8.1, 0.24);
      s.planks
        .dye("#a08a70")
        .box(x + (u + v) * 1.1, y + 5.6, z + (v - u) * 1.1, 4.4, 1, 0.12, u === v ? Math.PI / 2 : 0);
    }
    roofed(s, style, rect(x, z, 2.35, 2.3), y + 8.1, 2.3, { as: "shingle", hip: 2.1, eave: 0.6 });
  } else if (zona) {
    const high = level > 2 ? 11 : 8.5;
    plastered(s, createRng(i), rect(x, z, 2.4, 2.4), y - 2, y + high, "#b0aea2", {
      shape: s.concrete,
      every: 2.2,
      lit: 0.6,
      storey: 3.6,
    });
    band(s.concrete.dye("#8f8d84"), cornersOf(rect(x, z, 2.4, 2.4)), y + high - 0.3, 0.6, 0.5);
    roofed(s, style, rect(x, z, 2.5, 2.5), y + high + 1.9, 1, { hip: 2.3, eave: 0.6 });
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const)
      post(s, x + u * 2.2, z + v * 2.2, y + high, y + high + 1.9, 0.2, "#5b564e");
    s.glow.dye("#fff0c0").box(x, y + high + 0.5, z + 2.7, 1, 0.6, 0.24);
    s.extras.lamps.push({ at: [x, y + high + 0.8, z + 3], big: 2.6 });
  } else {
    const high = level > 2 ? 10.5 : 8;
    const roof = style.roof === "slate" ? s.slate : s.shingle;
    s.stone.dye(stone, 0.88).turned(
      x,
      y,
      z,
      [
        [3.7, -3],
        [3, 0.6],
      ],
      14,
    );
    turret(s, roof, x, z, y, y + high, 2.7, level > 2 ? 6.4 : 5, stone);
    if (level > 2) {
      s.stone.dye(stone).turned(
        x,
        y + high * 0.62,
        z,
        [
          [2.7, 0],
          [3.6, 0.7],
          [3.6, 1.1],
          [2.6, 1.1],
        ],
        14,
      );
      teeth(s, x, z, y + high * 0.62 + 1.1, 3.35, 9, stone);
    }
  }
  if (i % 2 === 0) flagpole(s, x, z, level > 1 ? 4 : 3, style, y + (level > 2 ? 16.6 : level > 1 ? 12.6 : 10.2), 1.1);
}

/** The gate over the river road. */
function gateHouse(s: Stuff, land: Land, at: Point, level: number, style: Style): void {
  const [x, z] = at;
  const y = land.heightAt(x, z);
  const zona = style.house === "shed";
  const stone = zona ? "#b0aea2" : style.house === "log" ? "#e2dccd" : "#cdc1aa";
  const { yaw } = gate;
  const wide = 5.4;
  const doors = (h: number, out: number) => {
    // Open: the town expects guests.
    for (const k of [-1, 1]) {
      const [dx, dz] = [x + k * (wide / 2 - 0.1), z - out];
      s.planks.dye("#7a5c40").box(dx, y, dz - 1.2, 0.2, h, 2.5, yaw);
      for (const f of [0.18, 0.75]) s.metal.dye("#5b5a58").box(dx, y + h * f, dz - 1.2, 0.28, 0.18, 2.4, yaw);
    }
  };
  if (level < 2 && zona) {
    checkpoint(s, x, y, z);
    flagpole(s, x + 4.1, z, 4.4, style, y + 2.9, 1.2);
  } else if (level < 2) {
    for (const k of [-1, 1]) {
      const px = x + k * (wide / 2 + 1.1);
      logBox(s, rect(px, z, 1, 1.5), y - 1, y + 5.2, "#8a6f52", 0.2);
    }
    s.logs
      .dye("#7a614a")
      .rod([x - 5, y + 4.6, z + 1.2], [x + 5, y + 4.6, z + 1.2], 0.26, 0.26, 7)
      .rod([x - 5, y + 4.6, z - 1.2], [x + 5, y + 4.6, z - 1.2], 0.26, 0.26, 7);
    s.planks.dye("#94795a").box(x, y + 5.1, z, 10.2, 0.24, 4.4);
    for (const u of [-1, -0.33, 0.33, 1])
      for (const v of [-1, 1]) post(s, x + u * 4.8, z + v * 1.9, y + 5.2, y + 7.6, 0.24);
    for (const v of [-1, 1]) s.planks.dye("#a08a70").box(x, y + 5.4, z + v * 2, 9.8, 0.9, 0.12);
    roofed(s, style, rect(x, z, 5, 2.1), y + 7.6, 2.3, { as: "shingle", hip: 1.6, eave: 0.7 });
    doors(4.2, 0.6);
    flagpole(s, x, z, 3, style, y + 9.8, 1.2);
  } else {
    const high = level > 2 ? 11.5 : 8.5;
    const shape = zona ? s.concrete : s.stone;
    for (const k of [-1, 1]) {
      const px = x + k * (wide / 2 + 2.4);
      if (zona) {
        plastered(s, createRng(k + 5), rect(px, z, 2.3, 2.6), y - 3, y + high, stone, { shape, every: 2, lit: 0.8 });
        band(shape.dye("#8f8d84"), cornersOf(rect(px, z, 2.3, 2.6)), y + high - 0.3, 0.6, 0.5);
        s.glow.dye("#fff0c0").box(px, y + high - 1.4, z + 2.9, 1.2, 0.7, 0.24);
        s.extras.lamps.push({ at: [px, y + high - 1, z + 3.2], big: 3 });
      } else if (style.roof === "slate") {
        s.stone.dye(stone, 0.88).turned(
          px,
          y,
          z,
          [
            [3.6, -4],
            [2.8, 0.8],
          ],
          14,
        );
        turret(s, s.slate, px, z, y, y + high, 2.5, level > 2 ? 8 : 6, stone);
      } else {
        octagon(s, px, z, 2.7, y - 4, y + high * 0.6, s.stone, stone, false);
        octagon(s, px, z, 2.4, y + high * 0.6, y + high, s.plaster, style.wash[0] as string);
        s.shingle.dye("#cbb79c").turned(
          px,
          y + high * 0.6 - 0.1,
          z,
          [
            [3.2, 0],
            [2.4, 0.8],
          ],
          8,
        );
        pear(s, px, z, y + high, level > 2 ? 1.9 : 1.6, "#5f8b7c", style.metal);
      }
    }
    // The arch and the room of the gatekeepers over it.
    shape.dye(stone).box(x, y + 4.6, z, wide + 0.6, high - 6, 4.2);
    for (let i = 0; i < 7; i++) {
      const [a0, a1] = [(i / 7) * Math.PI, ((i + 1) / 7) * Math.PI];
      const p = (a: number, v: number): Vec => [x - Math.cos(a) * (wide / 2), y + 2.6 + Math.sin(a) * 2, z + v];
      for (const [v, turn] of [
        [2.12, 1],
        [-2.12, -1],
      ] as const) {
        const f: Vec[] = [p(a0, v), p(a1, v), [p(a1, v)[0], y + 4.7, z + v], [p(a0, v)[0], y + 4.7, z + v]];
        shape.dye(stone, 0.95).face(turn > 0 ? f : f.reverse());
      }
      shape.dye(stone, 0.6).face([p(a0, -2.1), p(a1, -2.1), p(a1, 2.1), p(a0, 2.1)]);
    }
    const b = rect(x, z, wide / 2 + 0.3, 2.1);
    plastered(s, createRng(8), b, y + high - 1.6, y + high + 0.6, stone, {
      shape: zona ? s.concrete : s.timber,
      every: 1.6,
      lit: 1,
      size: [0.7, 1],
    });
    roofed(s, style, b, y + high + 0.6, 2.6, {
      as: zona ? "rust" : style.roof === "slate" ? "slate" : "shingle",
      eave: 0.6,
    });
    // A lifted grate hangs in the arch.
    s.metal.dye("#4a4742");
    for (let i = 0; i < 8; i++) {
      const u = x + ((i + 0.5) / 8 - 0.5) * wide;
      s.metal.rod([u, y + 3.3, z + 1.4], [u, y + 5, z + 1.4], 0.06, 0.06, 4);
    }
    s.metal.rod([x - wide / 2, y + 3.8, z + 1.4], [x + wide / 2, y + 3.8, z + 1.4], 0.06, 0.06, 4);
    doors(4, 1.8);
    s.cloth.dye(style.cloth).box(x, y + high - 4.6, z + 2.18, 1.9, 2.8, 0.05);
    s.cloth.dye(style.metal).box(x, y + high - 3.7, z + 2.2, 0.8, 0.8, 0.06, 0, 0.1);
  }
  lantern(s, x - wide / 2 + 0.2, y + 2.9, z + 2.6, 1.6);
  lantern(s, x + wide / 2 - 0.2, y + 2.9, z + 2.6, 1.6);
  brazier(s, x - 4.4, z - 6, land.heightAt(x - 4.4, z - 6));
  brazier(s, x + 4.4, z - 6, land.heightAt(x + 4.4, z - 6));
  barrel(s, x + 5.6, z - 5, land.heightAt(x + 5.6, z - 5));
  s.extras.folk.push(
    { at: [x - 3.4, land.heightAt(x - 3.4, z + 4), z + 4], yaw, who: "guard", clip: "idle" },
    { at: [x + 3.4, land.heightAt(x + 3.4, z + 4), z + 4], yaw, who: "guard", clip: "idle" },
  );
}

/** Walls, towers and the gate: logs first, then stone, then stone with galleries. */
export function buildWalls(s: Stuff, land: Land, level: number, style: Style): void {
  const line = wallLine(corners);
  const zona = style.house === "shed";
  line.forEach((a, i) => {
    let from = a;
    let to = line[(i + 1) % line.length] as Point;
    const aside = (p: Point, q: Point): Point => {
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return [p[0] + ((q[0] - p[0]) / long) * 5, p[1] + ((q[1] - p[1]) / long) * 5];
    };
    if (i === 0) from = aside(a, to);
    if (i === line.length - 1) to = aside(to, a);
    if (level < 2) {
      const m = mid(from, to);
      const fence = zona ? slabs : palisade;
      fence(s, land, from, m, 7 + i);
      fence(s, land, m, to, 70 + i);
    } else {
      const tone = zona ? "#a9a79b" : style.house === "log" ? "#ddd6c6" : "#c4b9a3";
      curtain(s, land, from, to, level > 2 ? 5.4 : 4.2, tone, zona ? "concrete" : "stone", level > 2 && i % 3 !== 1);
    }
  });
  for (const i of towers) tower(s, land, line[i] as Point, level, style, i);
  gateHouse(s, land, line[0] as Point, level, style);
}

/** The bridge on stone piers: a town over a canyon has only one way in. */
export function buildBridge(s: Stuff, land: Land, style: Style): void {
  const [ax, az] = bridge.from;
  const [bx, bz] = bridge.to;
  const long = Math.hypot(bx - ax, bz - az);
  const [dx, dz] = [(bx - ax) / long, (bz - az) / long];
  const yaw = Math.atan2(-dz, dx);
  const [y0, y1] = [heights.low, 7];
  const w = bridge.wide;
  const zona = style.house === "shed";
  const shape = zona ? s.concrete : s.stone;
  const tone = zona ? "#aeaca0" : "#c4b9a3";
  const deck = (t: number) => y0 + (y1 - y0) * t;
  const at = (t: number, y: number, v: number): Vec => [ax + (bx - ax) * t - dz * v, y, az + (bz - az) * t + dx * v];
  const spans = 5;
  for (let i = 0; i < spans; i++) {
    const [t0, t1] = [i / spans, (i + 1) / spans];
    const half = ((t1 - t0) * long) / 2 - 1.3;
    const n = 10;
    const m = (t0 + t1) / 2;
    const arch = Array.from({ length: n + 1 }, (_, k) => {
      const a = (k / n) * Math.PI;
      return { t: m - (Math.cos(a) * half) / long, y: deck(m) - 5.6 + Math.sin(a) * 4.5 };
    });
    for (let k = 0; k < n; k++) {
      const [p, q] = [arch[k], arch[k + 1]] as [{ t: number; y: number }, { t: number; y: number }];
      for (const v of [w / 2, -w / 2]) {
        const f = [at(p.t, p.y, v), at(q.t, q.y, v), at(q.t, deck(q.t) + 0.1, v), at(p.t, deck(p.t) + 0.1, v)];
        shape.dye(tone).face(v > 0 ? f : f.reverse(), [0.82, 0.82, 1, 1]);
      }
      shape.dye(tone, 0.6).face([at(p.t, p.y, w / 2), at(p.t, p.y, -w / 2), at(q.t, q.y, -w / 2), at(q.t, q.y, w / 2)]);
    }
  }
  for (let i = 0; i <= spans; i++) {
    const t = i / spans;
    const [x, , z] = at(t, 0, 0);
    const y = deck(t);
    const low = Math.min(land.heightAt(x, z), y) - 2.5;
    shape.dye(tone, 0.95).box(x, low, z, 2.7, y - low, w, yaw);
    // Breakwaters against the ice.
    for (const v of [-1, 1]) {
      const [px, , pz] = at(t, 0, v * (w / 2 + 0.6));
      shape.dye(tone, 0.88).turned(
        px,
        low,
        pz,
        [
          [1.5, 0],
          [1.3, y - low - 3],
          [0.05, y - low - 1.6],
        ],
        6,
      );
    }
  }
  // The road, kerbs and lanterns.
  s.stone
    .dye("#9d968a")
    .face([
      at(0, deck(0) + 0.1, w / 2),
      at(1, deck(1) + 0.1, w / 2),
      at(1, deck(1) + 0.1, -w / 2),
      at(0, deck(0) + 0.1, -w / 2),
    ]);
  for (const v of [-1, 1]) {
    const n = 14;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const p = at(t, deck(t), v * (w / 2 - 0.1));
      shape.dye(tone).box(p[0], p[1], p[2], long / n + 0.02, 1.05, 0.42, yaw);
      if (i % 4 === 1) {
        const q = at(t, deck(t) + 1, v * (w / 2 - 0.1));
        s.logs.dye("#54402e").rod(q, [q[0], q[1] + 2, q[2]], 0.09, 0.07, 6);
        lantern(s, q[0], q[1] + 2, q[2], 1.6);
      }
    }
  }
}
