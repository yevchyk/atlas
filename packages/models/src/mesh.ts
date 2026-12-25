import { BufferAttribute, BufferGeometry, Euler, Matrix3, Matrix4, Quaternion, Vector3 } from "three";
import type { SlotId, TileId } from "./materials";
import { slotIndex, tileIndex } from "./materials";

export type V3 = readonly [number, number, number];

/** Which joints move a vertex: the first joint, optionally blended with a second one by `w` (0..1). */
export type Skin = readonly [joint: number, joint2?: number, w?: number];

/** Quality of a build: 0 is the close-up model, 1 the normal one, 2 the far one. */
export type Lod = 0 | 1 | 2;
export const lods: readonly Lod[] = [0, 1, 2];

/** One cross-section of a loft: an oval around `c` spanned by the half-axes `u` and `v`. */
export interface Ring {
  c: V3;
  u: V3;
  v: V3;
  /** Scale of the half behind the centre (against `v`); 1 = symmetric. */
  back?: number;
  /** Superellipse exponent: 2 = oval, 4 = boxy. */
  e?: number;
  skin: Skin;
}

export interface Surface {
  slot: SlotId;
  tile?: TileId;
  /** Repeats of the detail tile per metre. */
  density?: number;
  /** Instead of `density`: how many times the tile lies across and along the whole part, whatever its size. */
  wrap?: readonly [number, number];
}

export interface LoftOptions extends Surface {
  /** Segments around, at LOD 0. */
  seg?: number;
  capStart?: boolean;
  capEnd?: boolean;
  /** Part of the circle to cover, in turns from the back seam (0..1); the whole circle by default. */
  arc?: readonly [number, number];
  /** Keep every ring at the far LOD too. */
  keepRings?: boolean;
}

/** Mixes a second material's colour into a vertex: dark backs, pale bellies, mud on hems. */
export type Tint = (p: V3, n: V3, slot: SlotId) => readonly [slot: SlotId, amount: number] | null;

/** Where a part's texture lives on the model's skin image, in 0..1. */
export interface Island {
  key: string;
  /** Size in metres, used to share the image fairly between parts. */
  w: number;
  h: number;
}
export type AtlasLayout = Record<string, { x: number; y: number; w: number; h: number }>;

const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const vec = { add, sub, cross, dot, len, norm };

/** A placement: position, rotation in radians (XYZ order) and scale. */
export function place(p: V3, rot: V3 = [0, 0, 0], scale: V3 | number = 1): Matrix4 {
  const s = typeof scale === "number" ? new Vector3(scale, scale, scale) : new Vector3(...scale);
  return new Matrix4().compose(
    new Vector3(...p),
    new Quaternion().setFromEuler(new Euler(rot[0], rot[1], rot[2], "XYZ")),
    s,
  );
}

const superCos = (a: number, e: number) => {
  const c = Math.cos(a);
  return e === 2 ? c : Math.sign(c) * Math.abs(c) ** (2 / e);
};
const superSin = (a: number, e: number) => {
  const s = Math.sin(a);
  return e === 2 ? s : Math.sign(s) * Math.abs(s) ** (2 / e);
};

/**
 * Builds one skinned mesh out of lofts, balls, boxes, plates and sheets.
 * Every primitive gets a material slot (colour), a detail tile and its own island on the skin image,
 * so a model can be recoloured by palette or covered with a painted texture without touching geometry.
 */
export class MeshBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private duv: number[] = [];
  private mat: number[] = [];
  private bones: number[] = [];
  private weight: number[] = [];
  private index: number[] = [];
  private island: number[] = [];
  private tints: number[] = [];
  private tint: Tint | null = null;
  readonly islands: Island[] = [];
  private matrix = new Matrix4();
  private normalMatrix = new Matrix3();
  private label = "body";
  private counters = new Map<string, number>();

  constructor(readonly lod: Lod = 0) {}

  get vertexCount() {
    return this.pos.length / 3;
  }
  get triangleCount() {
    return this.index.length / 3;
  }

  /** Segments around for this quality. */
  private segments(n: number): number {
    if (this.lod === 0) return n;
    return Math.max(this.lod === 1 ? 4 : 3, Math.round(n * (this.lod === 1 ? 0.62 : 0.4)));
  }

  /** Names the part being built: its islands on the skin image keep this name. */
  part(label: string, build: () => void): void {
    const outer = this.label;
    this.label = label;
    build();
    this.label = outer;
  }

  /** Colours everything built inside by place and slope, see `Tint`. */
  tinted(tint: Tint, build: () => void): void {
    const outer = this.tint;
    this.tint = tint;
    build();
    this.tint = outer;
  }

  /** Small things that only the closer models have: 0 = close-up only, 1 = also at normal distance. */
  detail(upTo: 0 | 1, build: () => void): void {
    if (this.lod <= upTo) build();
  }

  /** Builds inside a local frame (a hand, a saddle, the top of the head). */
  at(frame: Matrix4, build: () => void): void {
    const outer = this.matrix;
    this.matrix = outer.clone().multiply(frame);
    this.normalMatrix.getNormalMatrix(this.matrix);
    build();
    this.matrix = outer;
    this.normalMatrix.getNormalMatrix(this.matrix);
  }

  private openIsland(w: number, h: number): number {
    const n = this.counters.get(this.label) ?? 0;
    this.counters.set(this.label, n + 1);
    this.islands.push({ key: `${this.label}#${n}`, w: Math.max(w, 0.01), h: Math.max(h, 0.01) });
    return this.islands.length - 1;
  }

  private vertex(p: V3, n: V3, uv: readonly [number, number], island: number, s: Surface, skin: Skin): number {
    const size = this.islands[island] as Island;
    const v = new Vector3(...p).applyMatrix4(this.matrix);
    const m = new Vector3(...n).applyMatrix3(this.normalMatrix).normalize();
    this.pos.push(v.x, v.y, v.z);
    this.nor.push(m.x, m.y, m.z);
    this.uv.push(uv[0], uv[1]);
    const d = s.density ?? 4;
    const [across, along] = s.wrap ?? [size.w * d, size.h * d];
    this.duv.push(uv[0] * across, uv[1] * along);
    this.mat.push(slotIndex(s.slot), tileIndex(s.tile ?? "plain"));
    this.bones.push(skin[0], skin[1] ?? skin[0]);
    this.weight.push(skin[1] === undefined ? 0 : (skin[2] ?? 0));
    this.island.push(island);
    const mixed = this.tint?.([v.x, v.y, v.z], [m.x, m.y, m.z], s.slot);
    this.tints.push(slotIndex(mixed?.[0] ?? s.slot), Math.round(255 * Math.min(1, Math.max(0, mixed?.[1] ?? 0))));
    return this.pos.length / 3 - 1;
  }

  private triangle(a: number, b: number, c: number): void {
    // Mirrored frames turn triangles inside out; swap them back.
    if (this.matrix.determinant() < 0) this.index.push(a, c, b);
    else this.index.push(a, b, c);
  }

  /** The general loft: joins cross-sections into a smooth tube. */
  loft(all: readonly Ring[], o: LoftOptions): void {
    if (all.length < 2) return;
    const rings =
      this.lod === 2 && !o.keepRings && all.length > 4
        ? all.filter((_, i) => i === 0 || i === all.length - 1 || i % 2 === 0)
        : all;
    const seg = this.segments(o.seg ?? 10);
    const [from, to] = o.arc ?? [0, 1];
    const closed = to - from >= 1;
    const point = (r: Ring, j: number): V3 => {
      const a = -Math.PI / 2 + (from + ((to - from) * j) / seg) * Math.PI * 2;
      const e = r.e ?? 2;
      const cu = superCos(a, e);
      let sv = superSin(a, e);
      if (sv < 0) sv *= r.back ?? 1;
      return add(add(r.c, r.u, cu), r.v, sv);
    };
    const grid = rings.map((r) => Array.from({ length: seg + 1 }, (_, j) => point(r, j)));

    let around = 0;
    for (const row of grid) {
      let l = 0;
      for (let j = 0; j < seg; j++) l += len(sub(row[j + 1] as V3, row[j] as V3));
      around = Math.max(around, l);
    }
    const along = [0];
    for (let i = 1; i < rings.length; i++) {
      const step = len(sub((rings[i] as Ring).c, (rings[i - 1] as Ring).c));
      const flare = Math.abs(len((rings[i] as Ring).u) - len((rings[i - 1] as Ring).u));
      along.push((along[i - 1] as number) + Math.hypot(step, flare));
    }
    const total = along[along.length - 1] || 1;
    const isl = this.openIsland(around, total);

    const at = (i: number, j: number): V3 => {
      const row = grid[Math.min(Math.max(i, 0), grid.length - 1)] as V3[];
      if (closed) return row[((j % seg) + seg) % seg] as V3;
      return row[Math.min(Math.max(j, 0), seg)] as V3;
    };
    const normals = rings.map((r, i) =>
      Array.from({ length: seg + 1 }, (_, j) => {
        const du = sub(at(i, j + 1), at(i, j - 1));
        const dv = sub(at(i + 1, j), at(i - 1, j));
        let n = cross(du, dv);
        if (len(n) < 1e-9) {
          // A pole: the ring has shrunk to a point, so the surface faces along the axis.
          const axis = i === 0 ? sub(r.c, (rings[1] as Ring).c) : sub(r.c, (rings[i - 1] as Ring).c);
          n = axis;
        }
        return norm(n);
      }),
    );
    // Lofts can run either way along their axis: check once which side is out.
    let outward = 0;
    rings.forEach((r, i) => {
      for (let j = 0; j < seg; j++) outward += dot((normals[i] as V3[])[j] as V3, sub(at(i, j), r.c));
    });
    const flip = outward < 0;
    const ids = rings.map((r, i) =>
      Array.from({ length: seg + 1 }, (_, j) => {
        const n = (normals[i] as V3[])[j] as V3;
        const pole = len(sub(at(i, 0), at(i, Math.floor(seg / 2)))) < 1e-6;
        const facing: V3 = flip && !pole ? [-n[0], -n[1], -n[2]] : n;
        const p = (grid[i] as V3[])[j] as V3;
        return this.vertex(p, facing, [j / seg, (along[i] as number) / total], isl, o, r.skin);
      }),
    );
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let j = 0; j < seg; j++) {
        const a = (ids[i] as number[])[j] as number;
        const b = (ids[i] as number[])[j + 1] as number;
        const c = (ids[i + 1] as number[])[j] as number;
        const d = (ids[i + 1] as number[])[j + 1] as number;
        if (flip) {
          this.triangle(a, c, b);
          this.triangle(b, c, d);
        } else {
          this.triangle(a, b, c);
          this.triangle(b, d, c);
        }
      }
    }
    const cap = (i: number, inner: number) => {
      const r = rings[i] as Ring;
      const n = norm(sub(r.c, (rings[inner] as Ring).c));
      const mid = this.vertex(r.c, n, [0.5, i === 0 ? 0 : 1], isl, o, r.skin);
      const rim = Array.from({ length: seg + 1 }, (_, j) =>
        this.vertex((grid[i] as V3[])[j] as V3, n, [j / seg, i === 0 ? 0 : 1], isl, o, r.skin),
      );
      for (let j = 0; j < seg; j++) {
        const p0 = (grid[i] as V3[])[j] as V3;
        const p1 = (grid[i] as V3[])[j + 1] as V3;
        const face = cross(sub(p0, r.c), sub(p1, r.c));
        if (dot(face, n) >= 0) this.triangle(mid, rim[j] as number, rim[j + 1] as number);
        else this.triangle(mid, rim[j + 1] as number, rim[j] as number);
      }
    };
    if (o.capStart) cap(0, 1);
    if (o.capEnd) cap(rings.length - 1, rings.length - 2);
  }

  /**
   * A vertical loft for torsos, heads, skirts and hats. Each row is
   * [y, half-width, half-depth in front, half-depth behind, z of the centre, exponent].
   */
  column(
    rows: ReadonlyArray<readonly [y: number, rx: number, front: number, back?: number, cz?: number, e?: number]>,
    skin: Skin | ((y: number) => Skin),
    o: LoftOptions & { x?: number },
  ): void {
    this.loft(
      rows.map(([y, rx, front, back, cz, e]) => ({
        c: [o.x ?? 0, y, cz ?? 0] as V3,
        u: [Math.max(rx, 1e-5), 0, 0] as V3,
        v: [0, 0, Math.max(front, 1e-5)] as V3,
        back: (back ?? front) / Math.max(front, 1e-5),
        ...(e === undefined ? {} : { e }),
        skin: typeof skin === "function" ? skin(y) : skin,
      })),
      o,
    );
  }

  /** A tube along a path: limbs, tails, horns, shafts. `r` is one radius or [sideways, up]. */
  tube(
    path: ReadonlyArray<{ p: V3; r: number | readonly [number, number]; skin?: Skin }>,
    skin: Skin,
    o: LoftOptions & { up?: V3; e?: number },
  ): void {
    const up = o.up ?? [0, 0, 1];
    const rings: Ring[] = path.map((node, i) => {
      const before = path[Math.max(i - 1, 0)] as { p: V3 };
      const after = path[Math.min(i + 1, path.length - 1)] as { p: V3 };
      const t = norm(sub(after.p, before.p));
      let side = cross(up, t);
      if (len(side) < 1e-4) side = cross([1, 0, 0], t);
      side = norm(side);
      const lift = norm(cross(t, side));
      const [ra, rb] = typeof node.r === "number" ? [node.r, node.r] : node.r;
      return {
        c: node.p,
        u: [side[0] * ra, side[1] * ra, side[2] * ra],
        v: [lift[0] * rb, lift[1] * rb, lift[2] * rb],
        ...(o.e === undefined ? {} : { e: o.e }),
        skin: node.skin ?? skin,
      };
    });
    this.loft(rings, o);
  }

  ball(c: V3, r: V3 | number, skin: Skin, o: LoftOptions): void {
    const [rx, ry, rz] = typeof r === "number" ? [r, r, r] : r;
    const n = this.lod === 0 ? 6 : this.lod === 1 ? 4 : 3;
    this.loft(
      Array.from({ length: n + 1 }, (_, i) => {
        const a = -Math.PI / 2 + (Math.PI * i) / n;
        const k = Math.max(Math.cos(a), 1e-5);
        return { c: add(c, [0, Math.sin(a) * ry, 0]), u: [rx * k, 0, 0] as V3, v: [0, 0, rz * k] as V3, skin };
      }),
      { seg: 8, ...o, keepRings: true },
    );
  }

  /** Locks of fur, moss or feathers: thin cones that break up a smooth outline. */
  tufts(list: ReadonlyArray<{ p: V3; to: V3; r: number; skin?: Skin }>, skin: Skin, o: Surface): void {
    if (this.lod === 2 || list.length === 0) return;
    const isl = this.openIsland(0.3, 0.3);
    for (const t of list) {
      const dir = sub(t.to, t.p);
      let side = cross(dir, [0, 1, 0]);
      if (len(side) < 1e-6) side = [1, 0, 0];
      side = norm(side);
      const lift = norm(cross(side, dir));
      const base = [0, 1, 2].map((i): V3 => {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
        return add(add(t.p, side, Math.cos(a) * t.r), lift, Math.sin(a) * t.r * 0.6);
      });
      for (let i = 0; i < 3; i++) {
        const a = base[i] as V3;
        const c = base[(i + 1) % 3] as V3;
        // Soft normals: the lock shades like the coat under it, not like a spike.
        const na = norm(add(norm(sub(a, t.p)), lift, 0.8));
        const nc = norm(add(norm(sub(c, t.p)), lift, 0.8));
        const s = t.skin ?? skin;
        const ia = this.vertex(a, na, [i / 3, 0], isl, o, s);
        const ic = this.vertex(c, nc, [(i + 1) / 3, 0], isl, o, s);
        const tip = this.vertex(t.to, norm(add(na, nc)), [(i + 0.5) / 3, 1], isl, o, s);
        if (dot(cross(sub(c, a), sub(t.to, a)), add(na, nc)) > 0) this.triangle(ia, ic, tip);
        else this.triangle(ia, tip, ic);
      }
    }
  }

  /** A boulder: a rough ball with flat facets. The same seed always gives the same stone. */
  rock(c: V3, r: V3, seed: number, skin: Skin, o: Surface): void {
    const wide = this.lod === 0 ? 7 : this.lod === 1 ? 6 : 5;
    const tall = this.lod === 2 ? 3 : 4;
    const bump = (i: number, j: number) => {
      const h = Math.sin((i * 12.9898 + j * 78.233 + seed * 37.719) * 1.7) * 43758.5453;
      return 0.78 + 0.34 * (h - Math.floor(h));
    };
    const at = (i: number, j: number): V3 => {
      const a = (i / tall - 0.5) * Math.PI;
      const pole = i === 0 || i === tall;
      const t = ((j % wide) / wide) * Math.PI * 2 + (i % 2) * 0.4 + seed;
      const k = bump(i, pole ? 0 : j % wide);
      const flat = Math.cos(a) * k;
      return add(c, [Math.cos(t) * flat * r[0], Math.sin(a) * k * r[1], Math.sin(t) * flat * r[2]]);
    };
    const isl = this.openIsland((r[0] + r[2]) * Math.PI, r[1] * Math.PI);
    const face = (list: ReadonlyArray<readonly [number, number]>) => {
      const p = list.map(([i, j]) => at(i, j)) as [V3, V3, V3];
      let n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
      const out = sub(mix3(mix3(p[0], p[1], 0.5), p[2], 1 / 3), c);
      const inside = dot(n, out) < 0;
      if (inside) n = [-n[0], -n[1], -n[2]];
      // Facets stay visible, but the stone still rounds towards its edges.
      const ids = list.map(([i, j], k) =>
        this.vertex(p[k] as V3, norm(add(n, norm(sub(p[k] as V3, c)), 0.35)), [j / wide, i / tall], isl, o, skin),
      ) as [number, number, number];
      if (inside) this.triangle(ids[0], ids[2], ids[1]);
      else this.triangle(ids[0], ids[1], ids[2]);
    };
    for (let j = 0; j < wide; j++) {
      for (let i = 0; i < tall; i++) {
        if (i > 0)
          face([
            [i, j],
            [i, j + 1],
            [i + 1, j],
          ]);
        if (i < tall - 1)
          face([
            [i, j + 1],
            [i + 1, j + 1],
            [i + 1, j],
          ]);
      }
    }
  }

  /** A box with flat faces. */
  box(c: V3, size: V3, skin: Skin, o: Surface & { rot?: V3; taper?: number }): void {
    const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const k = o.taper ?? 1;
    const corner = (x: number, y: number, z: number): V3 => {
      const s = y > 0 ? k : 1;
      return [x * hx * s, y * hy, z * hz * s];
    };
    this.at(place(c, o.rot), () => {
      const faces: Array<[V3, V3, V3, V3]> = [
        [corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)],
        [corner(1, -1, -1), corner(-1, -1, -1), corner(-1, 1, -1), corner(1, 1, -1)],
        [corner(1, -1, 1), corner(1, -1, -1), corner(1, 1, -1), corner(1, 1, 1)],
        [corner(-1, -1, -1), corner(-1, -1, 1), corner(-1, 1, 1), corner(-1, 1, -1)],
        [corner(-1, 1, 1), corner(1, 1, 1), corner(1, 1, -1), corner(-1, 1, -1)],
        [corner(-1, -1, -1), corner(1, -1, -1), corner(1, -1, 1), corner(-1, -1, 1)],
      ];
      const isl = this.openIsland((size[0] + size[2]) * 2, size[1] + size[2]);
      faces.forEach((f, i) => {
        const n = norm(cross(sub(f[1], f[0]), sub(f[3], f[0])));
        const x = (i % 3) / 3;
        const y = Math.floor(i / 3) / 2;
        const ids = f.map((p, j) =>
          this.vertex(p, n, [x + (j === 1 || j === 2 ? 1 / 3 : 0), y + (j > 1 ? 0.5 : 0)], isl, o, skin),
        );
        this.triangle(ids[0] as number, ids[1] as number, ids[2] as number);
        this.triangle(ids[0] as number, ids[2] as number, ids[3] as number);
      });
    });
  }

  /**
   * A flat convex-ish shape cut from a sheet of the given thickness, in the local XY plane.
   * With `edge` the rim is thinner than the middle, as on a blade.
   */
  plate(
    shape: ReadonlyArray<readonly [number, number]>,
    thickness: number,
    skin: Skin,
    o: Surface & { edge?: number },
  ) {
    const cx = shape.reduce((s, p) => s + p[0], 0) / shape.length;
    const cy = shape.reduce((s, p) => s + p[1], 0) / shape.length;
    const xs = shape.map((p) => p[0]);
    const ys = shape.map((p) => p[1]);
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
    const [w, h] = [Math.max(...xs) - x0 || 1, Math.max(...ys) - y0 || 1];
    const rim = (thickness / 2) * (o.edge ?? 1);
    const isl = this.openIsland(w, h);
    const uvOf = (x: number, y: number): [number, number] => [(x - x0) / w, (y - y0) / h];
    let area = 0;
    shape.forEach((p, i) => {
      const q = shape[(i + 1) % shape.length] as readonly [number, number];
      area += p[0] * q[1] - q[0] * p[1];
    });
    const points = area < 0 ? [...shape].reverse() : shape;
    for (const side of [1, -1] as const) {
      const lean = (p: readonly [number, number]): V3 => {
        const out = norm([p[0] - cx, p[1] - cy, 0]);
        const slope = (thickness / 2 - rim) / (Math.min(w, h) / 2);
        return norm([out[0] * slope, out[1] * slope, side]);
      };
      const mid = this.vertex([cx, cy, (side * thickness) / 2], [0, 0, side], uvOf(cx, cy), isl, o, skin);
      const ids = points.map((p) => this.vertex([p[0], p[1], side * rim], lean(p), uvOf(p[0], p[1]), isl, o, skin));
      ids.forEach((id, i) => {
        const next = ids[(i + 1) % ids.length] as number;
        if (side > 0) this.triangle(mid, id, next);
        else this.triangle(mid, next, id);
      });
    }
    if (rim > 0.002) {
      points.forEach((p, i) => {
        const q = points[(i + 1) % points.length] as readonly [number, number];
        const n = norm([q[1] - p[1], p[0] - q[0], 0]);
        const a = this.vertex([p[0], p[1], rim], n, uvOf(p[0], p[1]), isl, o, skin);
        const b = this.vertex([p[0], p[1], -rim], n, uvOf(p[0], p[1]), isl, o, skin);
        const c = this.vertex([q[0], q[1], rim], n, uvOf(q[0], q[1]), isl, o, skin);
        const d = this.vertex([q[0], q[1], -rim], n, uvOf(q[0], q[1]), isl, o, skin);
        this.triangle(a, b, c);
        this.triangle(b, d, c);
      });
    }
  }

  /** A thin cloth or membrane seen from both sides: rows of points, each row with its own skinning. */
  sheet(rows: ReadonlyArray<{ points: readonly V3[]; skin: Skin | readonly Skin[] }>, o: Surface): void {
    const wide = rows[0]?.points.length ?? 0;
    if (rows.length < 2 || wide < 2) return;
    const p = (i: number, j: number): V3 => {
      const row = rows[Math.min(Math.max(i, 0), rows.length - 1)] as { points: readonly V3[] };
      return row.points[Math.min(Math.max(j, 0), wide - 1)] as V3;
    };
    const width = Math.max(...rows.map((_, i) => len(sub(p(i, wide - 1), p(i, 0)))));
    let height = 0;
    for (let i = 1; i < rows.length; i++) {
      height += len(sub(p(i, Math.floor(wide / 2)), p(i - 1, Math.floor(wide / 2))));
    }
    const isl = this.openIsland(width, height);
    for (const side of [1, -1] as const) {
      const ids = rows.map((row, i) =>
        row.points.map((point, j) => {
          const n = norm(cross(sub(p(i, j + 1), p(i, j - 1)), sub(p(i + 1, j), p(i - 1, j))));
          const skin = Array.isArray(row.skin[0]) ? ((row.skin as readonly Skin[])[j] as Skin) : (row.skin as Skin);
          const uv: [number, number] = [j / (wide - 1), i / (rows.length - 1)];
          return this.vertex(point, [n[0] * side, n[1] * side, n[2] * side], uv, isl, o, skin);
        }),
      );
      for (let i = 0; i + 1 < rows.length; i++) {
        for (let j = 0; j + 1 < wide; j++) {
          const a = (ids[i] as number[])[j] as number;
          const b = (ids[i] as number[])[j + 1] as number;
          const c = (ids[i + 1] as number[])[j] as number;
          const d = (ids[i + 1] as number[])[j + 1] as number;
          if (side > 0) {
            this.triangle(a, b, c);
            this.triangle(b, d, c);
          } else {
            this.triangle(a, c, b);
            this.triangle(b, c, d);
          }
        }
      }
    }
  }

  /**
   * Soft contact shadows baked into vertices: the model is dropped into a coarse voxel grid and every
   * vertex looks around itself. Cheap to compute, and it is what makes flat colours read as volume.
   */
  private occlusion(): Uint8Array {
    const n = this.vertexCount;
    const out = new Uint8Array(n).fill(255);
    if (n === 0) return out;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n * 3; i++) {
      const v = this.pos[i] as number;
      const k = i % 3;
      lo[k] = Math.min(lo[k] as number, v);
      hi[k] = Math.max(hi[k] as number, v);
    }
    const size = Math.max(...hi.map((h, k) => h - (lo[k] as number)));
    const cell = Math.max(size / 40, 0.02);
    const dim = hi.map((h, k) => Math.ceil((h - (lo[k] as number)) / cell) + 3) as [number, number, number];
    const grid = new Uint8Array(dim[0] * dim[1] * dim[2]);
    const at = (x: number, y: number, z: number) => {
      const i = Math.floor((x - (lo[0] as number)) / cell) + 1;
      const j = Math.floor((y - (lo[1] as number)) / cell) + 1;
      const k = Math.floor((z - (lo[2] as number)) / cell) + 1;
      if (i < 0 || j < 0 || k < 0 || i >= dim[0] || j >= dim[1] || k >= dim[2]) return -1;
      return i + dim[0] * (j + dim[1] * k);
    };
    const corner = (id: number): V3 => [
      this.pos[id * 3] as number,
      this.pos[id * 3 + 1] as number,
      this.pos[id * 3 + 2] as number,
    ];
    for (let t = 0; t < this.index.length; t += 3) {
      const a = corner(this.index[t] as number);
      const b = corner(this.index[t + 1] as number);
      const c = corner(this.index[t + 2] as number);
      const steps = Math.min(6, Math.max(1, Math.ceil(Math.max(len(sub(b, a)), len(sub(c, a))) / cell)));
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const p = add(add(a, sub(b, a), i / steps), sub(c, a), j / steps);
          const g = at(p[0], p[1], p[2]);
          if (g >= 0) grid[g] = 1;
        }
      }
    }
    const rays: V3[] = [];
    for (let i = 0; i < 18; i++) {
      const y = 1 - ((i + 0.5) * 2) / 18;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.399963;
      rays.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    for (let i = 0; i < n; i++) {
      const p = corner(i);
      const m: V3 = [this.nor[i * 3] as number, this.nor[i * 3 + 1] as number, this.nor[i * 3 + 2] as number];
      const start = add(p, m, cell * 1.6);
      let hit = 0;
      let all = 0;
      for (const ray of rays) {
        const facing = dot(ray, m);
        if (facing < 0.15) continue;
        const w = facing * (ray[1] > 0 ? 1.25 : 0.8);
        all += w;
        for (let s = 1; s <= 6; s++) {
          const q = add(start, ray, s * cell * 1.1);
          const g = at(q[0], q[1], q[2]);
          if (g < 0) break;
          if (grid[g]) {
            hit += w * (1 - (s - 1) / 7);
            break;
          }
        }
      }
      const open = all > 0 ? 1 - hit / all : 1;
      out[i] = Math.round(255 * Math.min(1, 0.25 + 0.75 * open ** 1.15));
    }
    return out;
  }

  /** The finished geometry. Skin-image coordinates come from the layout shared by all LODs and variants. */
  build(layout: AtlasLayout): BufferGeometry {
    const n = this.vertexCount;
    const geometry = new BufferGeometry();
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const island = this.islands[this.island[i] as number] as Island;
      const rect = layout[island.key] ?? { x: 0, y: 0, w: 1, h: 1 };
      uv[i * 2] = rect.x + rect.w * Math.min(1, Math.max(0, this.uv[i * 2] as number));
      uv[i * 2 + 1] = rect.y + rect.h * Math.min(1, Math.max(0, this.uv[i * 2 + 1] as number));
    }
    const ao = this.occlusion();
    // slot, tile, occlusion, weight of the second joint
    const mat = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      mat[i * 4] = this.mat[i * 2] as number;
      mat[i * 4 + 1] = this.mat[i * 2 + 1] as number;
      mat[i * 4 + 2] = ao[i] as number;
      mat[i * 4 + 3] = Math.round(255 * (this.weight[i] as number));
    }
    // first joint, second joint, second colour, how much of it
    const bones = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      bones[i * 4] = this.bones[i * 2] as number;
      bones[i * 4 + 1] = this.bones[i * 2 + 1] as number;
      bones[i * 4 + 2] = this.tints[i * 2] as number;
      bones[i * 4 + 3] = this.tints[i * 2 + 1] as number;
    }
    const normals = new Int8Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) normals[i * 4 + k] = Math.round(127 * (this.nor[i * 3 + k] as number));
    }
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    geometry.setAttribute("normal", new BufferAttribute(normals, 4, true));
    geometry.setAttribute("uv", new BufferAttribute(uv, 2));
    geometry.setAttribute("duv", new BufferAttribute(new Float32Array(this.duv), 2));
    geometry.setAttribute("aMat", new BufferAttribute(mat, 4));
    geometry.setAttribute("aBones", new BufferAttribute(bones, 4));
    geometry.setIndex(n > 65535 ? this.index : new BufferAttribute(new Uint16Array(this.index), 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Packs islands on a square image: rows of parts, tallest first, with a small gap against bleeding. */
export function packIslands(islands: readonly Island[]): AtlasLayout {
  const biggest = new Map<string, Island>();
  for (const i of islands) {
    const seen = biggest.get(i.key);
    biggest.set(i.key, seen ? { key: i.key, w: Math.max(seen.w, i.w), h: Math.max(seen.h, i.h) } : { ...i });
  }
  // Tiny parts still need a few pixels, or nobody can paint them.
  const area = [...biggest.values()].reduce((s, i) => s + i.w * i.h, 0);
  const least = Math.sqrt(area) * 0.03;
  const parts = [...biggest.values()]
    .map((i) => ({ key: i.key, w: Math.max(i.w, least), h: Math.max(i.h, least) }))
    .sort((a, b) => b.h - a.h || b.w - a.w || (a.key < b.key ? -1 : 1));
  const gap = least * 0.15;
  const pack = (width: number) => {
    const rects: AtlasLayout = {};
    let x = 0;
    let y = 0;
    let row = 0;
    for (const part of parts) {
      if (x > 0 && x + part.w > width) {
        x = 0;
        y += row + gap;
        row = 0;
      }
      rects[part.key] = { x, y, w: part.w, h: part.h };
      x += part.w + gap;
      row = Math.max(row, part.h);
    }
    return { rects, height: y + row };
  };
  const widest = Math.max(...parts.map((p) => p.w), 0.01);
  let width = Math.max(widest, Math.sqrt(area));
  let best = pack(width);
  for (let i = 0; i < 24 && best.height > width; i++) {
    width *= 1.04;
    best = pack(width);
  }
  const scale = 1 / Math.max(width, best.height);
  for (const rect of Object.values(best.rects)) {
    rect.x *= scale;
    rect.y *= scale;
    rect.w *= scale;
    rect.h *= scale;
  }
  return best.rects;
}
