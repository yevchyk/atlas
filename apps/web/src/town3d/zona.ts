import { createRng, type Rng } from "@atlas/shared";
import type { Vec } from "../battle3d/shape";
import { pane } from "./kit";
import type { Land } from "./land";
import type { Stuff } from "./paints";
import type { Point } from "./plan";

/** What people of the Zone build of: slabs of a fence, sheets of iron, boxes that came by rail and never left. */

const cross = ([ax, ay, az]: Vec, [bx, by, bz]: Vec, [cx, cy, cz]: Vec): Vec => {
  const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

/** One slab of the fence that stands around every works of the old country: rows of flat pyramids on both sides. */
function slab(s: Stuff, x: number, y: number, z: number, along: Point, long: number, lean: number): void {
  const [ux, uz] = along;
  const [nx, nz] = [uz, -ux];
  const [high, thick] = [2.9, 0.09];
  const at = (u: number, h: number, d: number): Vec => {
    const off = d + lean * h;
    return [x + ux * u + nx * off, y + h, z + uz * u + nz * off];
  };
  const face = (points: Vec[], out: number, shades?: number[]) => {
    const [cx, , cz] = cross(points[0] as Vec, points[1] as Vec, points[2] as Vec);
    const right = (cx * nx + cz * nz) * out > 0;
    s.concrete.face(right ? points : [...points].reverse(), right || !shades ? shades : [...shades].reverse());
  };
  const half = long / 2 - 0.03;
  for (const k of [1, -1]) {
    const d = k * thick;
    face([at(-half, -0.4, d), at(half, -0.4, d), at(half, high, d), at(-half, high, d)], k, [0.55, 0.55, 1, 1]);
    for (let row = 0; row < 2; row++)
      for (let i = 0; i < 3; i++) {
        const [u, h, w, t] = [(i - 1) * (long / 3.1), 0.85 + row * 1.25, long / 6.6, 0.56];
        const top = at(u, h, d + k * 0.12);
        const rim = [at(u + w, h, d), at(u, h + t, d), at(u - w, h, d), at(u, h - t, d)];
        for (const [j, p] of rim.entries()) face([top, p, rim[(j + 1) % 4] as Vec], k);
      }
  }
  s.concrete.face([at(-half, high, thick), at(half, high, thick), at(half, high, -thick), at(-half, high, -thick)]);
}

/** A fence of slabs with wire over it; here and there one has fallen and iron stands in its place. */
export function slabs(s: Stuff, land: Land, a: Point, b: Point, seed: number): void {
  const rng = createRng(seed);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round(long / 2.9));
  const step = long / n;
  const along: Point = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const yaw = Math.atan2(-along[1], along[0]);
  let wire: Vec[] | null = null;
  for (let i = 0; i < n; i++) {
    const m = (i + 0.5) * step;
    const [x, z] = [a[0] + along[0] * m, a[1] + along[1] * m];
    const y = land.heightAt(x, z);
    if (rng.next() < 0.14) {
      s.rust.dye(rng.next() < 0.5 ? "#b57a4e" : "#7c8a80").box(x, y - 0.4, z, step, 3 + rng.next() * 0.3, 0.1, yaw);
      s.logs.dye("#6d5740").box(x, y + 1.4, z, step, 0.14, 0.3, yaw);
    } else {
      s.concrete.dye("#c3c0b2", 0.8 + rng.next() * 0.25);
      slab(s, x, y, z, along, step, (rng.next() - 0.5) * 0.09);
    }
    s.concrete.dye("#8f8d84").box(x, y - 0.5, z, 0.5, 0.75, 0.7, yaw);
    // Wire on irons bent outwards.
    const tip: Vec = [x + along[1] * 0.35, y + 3.6, z - along[0] * 0.35];
    s.metal.dye("#5d5247").rod([x, y + 2.8, z], tip, 0.035, 0.03, 4);
    const low: Vec = [x + along[1] * 0.17, y + 3.2, z - along[0] * 0.17];
    if (wire) {
      s.metal.dye("#77706a").rod(wire[0] as Vec, tip, 0.018, 0.018, 3);
      s.metal.rod(wire[1] as Vec, low, 0.018, 0.018, 3);
    }
    wire = [tip, low];
  }
}

/** A mast of angle iron with a cabin and a searchlight. */
export function mast(s: Stuff, x: number, y: number, z: number): void {
  const [foot, neck, floor] = [1.9, 1.35, 6.2];
  const legs = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  for (const [u, v] of legs) s.concrete.dye("#a5a296").box(x + u * foot, y - 0.8, z + v * foot, 0.8, 1.1, 0.8);
  s.metal.dye("#8a5f45");
  const at = (i: number, h: number): Vec => {
    const [u, v] = legs[i % 4] as (typeof legs)[number];
    const r = foot + ((neck - foot) * h) / floor;
    return [x + u * r, y + h, z + v * r];
  };
  for (let i = 0; i < 4; i++) {
    s.metal.rod(at(i, 0), at(i, floor), 0.1, 0.08, 4);
    for (const h of [0.3, 2.3, 4.3]) {
      s.metal.rod(at(i, h), at(i + 1, h + 1.9), 0.045, 0.045, 3);
      s.metal.rod(at(i + 1, h), at(i, h + 1.9), 0.045, 0.045, 3);
    }
  }
  s.planks.dye("#7d6b58").box(x, y + floor, z, 3.7, 0.18, 3.7);
  s.rust.dye("#c4d2b8");
  for (const [w, d, u, v] of [
    [3.5, 0.08, 0, 1.7],
    [3.5, 0.08, 0, -1.7],
    [0.08, 3.4, 1.7, 0],
    [0.08, 3.4, -1.7, 0],
  ] as const)
    s.rust.box(x + u, y + floor + 0.18, z + v, w, 1.05, d);
  for (const [u, v] of legs)
    s.metal.dye("#8a5f45").rod([x + u * 1.65, y + floor, z + v * 1.65], [x + u * 1.65, y + 8.6, z + v * 1.65], 0.06);
  s.rust.dye("#f0a070").box(x, y + 8.6, z, 4.5, 0.14, 4.5, 0, 0.94);
  s.metal.dye("#4a4a48").box(x, y + 8.75, z + 1.4, 0.5, 0.3, 0.5);
  s.glow.dye("#fff0c0").box(x, y + 9, z + 1.72, 0.85, 0.62, 0.2);
  s.extras.lamps.push({ at: [x, y + 9.3, z + 2.1], big: 2.2 });
}

/** The gate: blocks, a booth, a canopy of iron and a boom that is up for guests. */
export function checkpoint(s: Stuff, x: number, y: number, z: number): void {
  for (const k of [-1, 1]) {
    for (let row = 0; row < 3; row++)
      s.concrete
        .dye(row % 2 ? "#b9b6a9" : "#a5a296")
        .box(x + k * (4.1 + (row % 2) * 0.12), y - 0.6 + row * 1.15, z, 2.3, 1.12, 2.6 - row * 0.1);
    for (const v of [-1.1, 1.1])
      s.metal.dye("#6e5a49").rod([x + k * 3.3, y + 2.8, z + v], [x + k * 3.3, y + 5.6, z + v], 0.1, 0.1, 5);
  }
  s.rust.dye("#f0a070").box(x, y + 5.6, z, 9.4, 0.16, 4);
  s.rust.dye("#c98058").box(x, y + 5.76, z, 9, 0.5, 0.14);
  s.metal.dye("#6e5a49");
  for (const v of [-1.1, 1.1]) s.metal.rod([x - 4.4, y + 5.5, z + v], [x + 4.4, y + 5.5, z + v], 0.09, 0.09, 4);
  boom(s, x, y, z);
  // A yellow triangle on the block: everybody knows what it means, nobody turns back.
  const sign = (d: number, color: string, big: number): void => {
    const [cx, cy, cz] = [x + 4.1, y + 2.05, z + 1.32 + d];
    s.cloth.dye(color).face([
      [cx - 0.75 * big, cy - 0.5 * big, cz],
      [cx + 0.75 * big, cy - 0.5 * big, cz],
      [cx, cy + 0.8 * big, cz],
    ]);
  };
  sign(0, "#26221c", 1.12);
  sign(0.02, "#e2b23a", 0.92);
  sign(0.04, "#26221c", 0.3);
}

/** A striped pole over the road, lifted: the town expects guests. */
export function boom(s: Stuff, x: number, y: number, z: number): void {
  const n = 7;
  const [bx, bz, lean] = [x - 2.75, z + 2.5, 0.34];
  s.concrete.dye("#8f8d84").box(bx, y, bz, 0.6, 1.2, 0.6);
  for (let i = 0; i < n; i++) {
    const p = (k: number): Vec => [bx + Math.sin(lean) * k * 0.78, y + 1 + Math.cos(lean) * k * 0.78, bz];
    s.cloth.dye(i % 2 ? "#e9e2d0" : "#b23a2b").rod(p(i), p(i + 1), 0.085, 0.085, 5);
  }
}

/** Tyres one on another. */
export function tyres(s: Stuff, x: number, y: number, z: number, n: number): void {
  for (let i = 0; i < n; i++) {
    s.concrete.dye(i % 2 ? "#3a3733" : "#2f2c29").turned(
      x + ((i * 5) % 3) * 0.05,
      y + i * 0.27,
      z - ((i * 7) % 3) * 0.04,
      [
        [0.3, 0.02],
        [0.52, 0],
        [0.56, 0.14],
        [0.5, 0.27],
        [0.28, 0.24],
      ],
      11,
    );
  }
}

/** Posts and wire, and on them whatever was found: somebody's door, a pallet, a sheet of iron. Before there is a fence. */
export function scraps(s: Stuff, land: Land, a: Point, b: Point, seed: number): void {
  const rng = createRng(seed);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round(long / 2.6));
  const step = long / n;
  const along: Point = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const yaw = Math.atan2(-along[1], along[0]);
  const at = (m: number, up: number): Vec => {
    const [x, z] = [a[0] + along[0] * m, a[1] + along[1] * m];
    return [x, land.heightAt(x, z) + up, z];
  };
  for (let i = 0; i <= n; i++) {
    s.metal.dye("#6d5d4d").rod(at(i * step, -0.4), at(i * step, 1.7), 0.06, 0.05, 5);
    if (i === n) break;
    for (const h of [0.55, 1.05, 1.55])
      s.metal.dye("#7d756b").rod(at(i * step, h), at((i + 1) * step, h), 0.02, 0.02, 3);
    const [x, y, z] = at((i + 0.5) * step, 0);
    const found = rng.next();
    if (found < 0.2) {
      const paint = ["#7fa3b0", "#8fa07a", "#b98d5f", "#a9b7a4"][Math.floor(rng.next() * 4)] as string;
      s.planks.dye(paint).box(x, y - 0.1, z, 0.98, 2.1, 0.09, yaw + 0.05);
      s.metal.dye("#c9b98f").box(x + along[0] * 0.36, y + 0.95, z + along[1] * 0.36, 0.1, 0.07, 0.24, yaw);
    } else if (found < 0.4) {
      s.rust
        .dye(rng.next() < 0.5 ? "#b57a4e" : "#8a9a90")
        .box(x, y - 0.2, z, step * 0.88, 1.35 + rng.next() * 0.4, 0.07, yaw);
    } else if (found < 0.56) {
      for (let k = 0; k < 5; k++)
        s.planks.dye("#a08a6c", 0.8 + k * 0.06).box(x, y + 0.08 + k * 0.27, z, 1.25, 0.17, 0.05, yaw);
    } else if (found < 0.64) tyres(s, x, y, z, 2 + Math.floor(rng.next() * 2));
  }
}

const paints = ["#9fccc0", "#f0a06a", "#c6c98a", "#a9c8da", "#f2c878"];

/** A box that once went by rail: ribs, a door with bars, a window cut out and a pipe. Sometimes one on another. */
export function container(
  s: Stuff,
  rng: Rng,
  at: { x: number; y: number; z: number; yaw: number; size: number },
  seed: number,
): void {
  const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
  const out = (u: number, v: number): Point => [at.x + cos * u + sin * v, at.z - sin * u + cos * v];
  const [long, wide, tall] = [6.4 * at.size, 2.7 * at.size, 2.6];
  const floors = seed % 2 === 0 && at.size > 0.9 ? 2 : 1;
  for (let i = 0; i < floors; i++) {
    const y = at.y + 0.25 + i * tall;
    const [x, z] = out(i * 0.5, 0);
    const paint = paints[(seed + i * 2) % paints.length] as string;
    s.rust.dye(paint).box(x, y, z, long, tall - 0.06, wide, at.yaw);
    s.metal.dye(paint, 0.55);
    for (let k = 0; k <= 10; k++)
      for (const v of [-1, 1]) {
        const [rx, rz] = out(i * 0.5 + (k / 10 - 0.5) * (long - 0.1), v * (wide / 2 + 0.03));
        s.metal.box(rx, y, rz, 0.13, tall - 0.06, 0.08, at.yaw);
      }
    const [wx, wz] = out(i * 0.5 + long * 0.22, wide / 2 + 0.08);
    pane(s, wx, y + 1, wz, at.yaw, 1.25, 0.85, rng.next() < 0.6);
    if (i === 0) {
      const [dx, dz] = out(-long * 0.2, wide / 2 + 0.08);
      s.planks.dye("#6b5843").box(dx, y, dz, 1, 2, 0.1, at.yaw);
    } else {
      // A ladder to the upper one.
      for (const u of [-0.3, 0.3]) {
        const [fx, fz] = out(-long * 0.38 + u, wide / 2 + 1.1);
        const [tx, tz] = out(-long * 0.38 + u, wide / 2 + 0.15);
        s.metal.dye("#6e5a49").rod([fx, at.y, fz], [tx, y + 0.6, tz], 0.05, 0.05, 4);
      }
    }
  }
  s.concrete.dye("#a5a296");
  for (const u of [-0.38, 0.38]) {
    const [bx, bz] = out(u * long, 0);
    s.concrete.box(bx, at.y - 0.9, bz, 0.6, 1.2, wide * 1.02, at.yaw);
  }
  const [px, pz] = out(long * 0.36, -wide * 0.2);
  const top = at.y + 0.2 + floors * tall;
  s.metal.dye("#5b564e").rod([px, top, pz], [px, top + 1.5, pz], 0.11, 0.11, 6);
  if (seed % 2) s.extras.smokes.push({ at: [px, top + 1.8, pz], big: 0.45 });
}
