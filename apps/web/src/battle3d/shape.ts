import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";

export type Vec = readonly [number, number, number];
type Flat = readonly [number, number];

const tint = new Color();
const u = new Vector3();
const v = new Vector3();

/** Collects flat faces for things that never move: houses, walls, bridges. Texture places are in metres. */
export class Shape {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private index: number[] = [];
  private paint: [number, number, number] = [1, 1, 1];
  /** For every vertex the number of its house, and whether it hangs on the plane the house is cut at. */
  private house: number[] = [];
  private peaks: number[] = [];
  /** The house that the faces to come belong to, see `Cutaway`; 0 is never opened. */
  unit = 0;

  get triangles(): number {
    return this.index.length / 3;
  }

  /** Colour of the faces that follow, over the texture. */
  dye(color: string, lightness = 1): this {
    tint.set(color).multiplyScalar(lightness);
    this.paint = [tint.r, tint.g, tint.b];
    return this;
  }

  private vertex(p: Vec, n: Vector3, tu: number, tv: number, shade: number, hung = 0): number {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(tu, tv);
    this.color.push(this.paint[0] * shade, this.paint[1] * shade, this.paint[2] * shade);
    this.house.push(this.unit, hung);
    this.peaks[this.unit] = Math.max(this.peaks[this.unit] ?? 0, p[1]);
    return this.position.length / 3 - 1;
  }

  /**
   * One wall of an open house: its thickness as seen from above, and its side as seen from the room. `a → b` is
   * the outer edge, `d → c` the inner one. Until the house is cut the upper corners lie on the ground, then they
   * rise to the cut; `high` is how high that is.
   */
  opened(a: Flat, b: Flat, c: Flat, d: Flat, high: number): this {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (long < 0.05) return this;
    const up = new Vector3(0, 1, 0);
    const room = new Vector3((b[1] - a[1]) / long, 0, (a[0] - b[0]) / long);
    const thick = Math.hypot(d[0] - a[0], d[1] - a[1]);
    const [p, q, r, s] = [
      this.vertex([a[0], 0, a[1]], up, 0, 0, 1.5, 2),
      this.vertex([b[0], 0, b[1]], up, long, 0, 1.5, 2),
      this.vertex([c[0], 0, c[1]], up, long, thick, 1.5, 2),
      this.vertex([d[0], 0, d[1]], up, 0, thick, 1.5, 2),
    ];
    this.index.push(p, q, r, p, r, s);
    const [t, u0, v0, w] = [
      this.vertex([c[0], 0.05, c[1]], room, 0, 0, 0.5),
      this.vertex([d[0], 0.05, d[1]], room, long, 0, 0.5),
      this.vertex([d[0], 0, d[1]], room, long, high, 0.8, 1),
      this.vertex([c[0], 0, c[1]], room, 0, high, 0.8, 1),
    ];
    this.index.push(t, u0, v0, t, v0, w);
    return this;
  }

  /** The highest point of a house. */
  peak(unit: number): number {
    return this.peaks[unit] ?? 0;
  }

  /**
   * A flat polygon, counter-clockwise as seen from outside. The texture runs along the first edge;
   * `shades` darken single corners (the foot of a wall, the inside of a gate).
   */
  face(points: readonly Vec[], shades?: readonly number[], offset: readonly [number, number] = [0, 0]): this {
    const [a, b, c] = points as [Vec, Vec, Vec];
    u.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    v.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = new Vector3().crossVectors(u, v);
    if (n.lengthSq() < 1e-10) return this;
    n.normalize();
    const w = new Vector3().crossVectors(n, u);
    const first = points.map((p, i) => {
      const d = [p[0] - a[0], p[1] - a[1], p[2] - a[2]] as const;
      return this.vertex(
        p,
        n,
        d[0] * u.x + d[1] * u.y + d[2] * u.z + offset[0],
        d[0] * w.x + d[1] * w.y + d[2] * w.z + offset[1],
        shades?.[i] ?? 1,
      );
    })[0] as number;
    for (let i = 1; i + 1 < points.length; i++) this.index.push(first, first + i, first + i + 1);
    return this;
  }

  /** A quad with the whole texture on it: windows, doors, signs. */
  picture(a: Vec, b: Vec, c: Vec, d: Vec, box: readonly [number, number, number, number] = [0, 0, 1, 1]): this {
    u.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    v.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const n = new Vector3().crossVectors(u, v).normalize();
    const i = this.vertex(a, n, box[0], box[1], 1);
    this.vertex(b, n, box[2], box[1], 1);
    this.vertex(c, n, box[2], box[3], 1);
    this.vertex(d, n, box[0], box[3], 1);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  /** A box standing at `x, y, z` (middle of its base), turned by `yaw`. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, taper = 1): this {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const at = (px: number, py: number, pz: number): Vec => [x + px * c + pz * s, y + py, z + pz * c - px * s];
    const [a, b] = [w / 2, d / 2];
    const low = [at(-a, 0, b), at(a, 0, b), at(a, 0, -b), at(-a, 0, -b)] as const;
    const [ta, tb] = [a * taper, b * taper];
    const high = [at(-ta, h, tb), at(ta, h, tb), at(ta, h, -tb), at(-ta, h, -tb)] as const;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face([low[i] as Vec, low[j] as Vec, high[j] as Vec, high[i] as Vec]);
    }
    return this.face(high).face([low[3], low[2], low[1], low[0]]);
  }

  /** Something round, from rings of (radius, height): towers, columns, spires, barrels. */
  turned(x: number, y: number, z: number, rings: ReadonlyArray<readonly [number, number]>, sides = 10): this {
    const ringAt = (k: number, i: number): Vec => {
      const [r, h] = rings[k] as readonly [number, number];
      const a = (i / sides) * Math.PI * 2;
      return [x + Math.sin(a) * r, y + h, z + Math.cos(a) * r];
    };
    const n = new Vector3();
    let along = 0;
    for (let k = 0; k + 1 < rings.length; k++) {
      const [r0, h0] = rings[k] as readonly [number, number];
      const [r1, h1] = rings[k + 1] as readonly [number, number];
      const slope = Math.hypot(r1 - r0, h1 - h0) || 1e-6;
      const turn = Math.PI * 2 * Math.max(r0, r1);
      const row = (ring: number, h: number, tv: number) => {
        const ids: number[] = [];
        for (let i = 0; i <= sides; i++) {
          const a = (i / sides) * Math.PI * 2;
          n.set((Math.sin(a) * (h1 - h0)) / slope, (r0 - r1) / slope, (Math.cos(a) * (h1 - h0)) / slope);
          const p = ringAt(ring, i % sides);
          ids.push(this.vertex([p[0], y + h, p[2]], n, (i / sides) * turn, tv, 1));
        }
        return ids;
      };
      const low = row(k, h0, along);
      const high = row(k + 1, h1, along + slope);
      along += slope;
      for (let i = 0; i < sides; i++) {
        const [a, b, c, d] = [low[i], low[i + 1], high[i + 1], high[i]] as [number, number, number, number];
        if (r0 > 1e-4) this.index.push(a, b, c);
        if (r1 > 1e-4) this.index.push(a, c, d);
      }
    }
    return this;
  }

  /** A round beam from one point to another: logs, poles, ropes, branches. The grain runs along it. */
  rod(from: Vec, to: Vec, r0: number, r1 = r0, sides = 6): this {
    const way = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const long = way.length();
    if (long < 1e-4) return this;
    way.divideScalar(long);
    const right = new Vector3(0, 1, 0);
    if (Math.abs(way.y) > 0.9) right.set(1, 0, 0);
    right.cross(way).normalize();
    const up = new Vector3().crossVectors(way, right);
    const n = new Vector3();
    const row = (end: Vec, r: number, tu: number) =>
      Array.from({ length: sides + 1 }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        n.copy(right).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        return this.vertex(
          [end[0] + n.x * r, end[1] + n.y * r, end[2] + n.z * r],
          n,
          tu,
          (i / sides) * Math.PI * 2 * Math.max(r0, r1),
          1,
        );
      });
    const [low, high] = [row(from, r0, 0), row(to, r1, long)];
    for (let i = 0; i < sides; i++) {
      const [a, b, c, d] = [low[i], low[i + 1], high[i + 1], high[i]] as [number, number, number, number];
      this.index.push(a, b, c, a, c, d);
    }
    // The cut ends.
    for (const [end, r, s] of [
      [from, r0, -1],
      [to, r1, 1],
    ] as const) {
      if (r < 0.03) continue;
      n.copy(way).multiplyScalar(s);
      const middle = this.vertex(end, n, 0, 0, 1.15);
      const edge = Array.from({ length: sides + 1 }, (_, i) => {
        const a = (i / sides) * Math.PI * 2 * s;
        const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
        return this.vertex(
          [end[0] + right.x * x + up.x * y, end[1] + right.y * x + up.y * y, end[2] + right.z * x + up.z * y],
          n,
          x,
          y,
          1.15,
        );
      });
      for (let i = 0; i < sides; i++) this.index.push(middle, edge[i] as number, edge[i + 1] as number);
    }
    return this;
  }

  /**
   * A soft body through rings of points, from the bottom up; every ring goes the same way round as `turned`
   * does. Thatch, sacks, boats, mounds. `cap` closes the last ring.
   */
  loft(rings: ReadonlyArray<readonly Vec[]>, cap = false, shades?: readonly number[]): this {
    const wide = rings[0]?.length ?? 0;
    const at = (k: number, i: number) => (rings[k] as readonly Vec[])[((i % wide) + wide) % wide] as Vec;
    const [du, dv, n] = [new Vector3(), new Vector3(), new Vector3()];
    let along = 0;
    const ids = rings.map((ring, k) => {
      const [below, above] = [Math.max(0, k - 1), Math.min(rings.length - 1, k + 1)];
      if (k > 0) {
        const [p, q] = [at(k - 1, 0), at(k, 0)];
        along += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      }
      let round = 0;
      return Array.from({ length: wide + 1 }, (_, i) => {
        const p = at(k, i);
        if (i > 0) {
          const q = at(k, i - 1);
          round += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        }
        const [l, r, b, a] = [at(k, i - 1), at(k, i + 1), at(below, i), at(above, i)];
        du.set(r[0] - l[0], r[1] - l[1], r[2] - l[2]);
        dv.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        n.crossVectors(du, dv);
        if (n.lengthSq() < 1e-10) n.set(0, 1, 0);
        else n.normalize();
        return this.vertex(ring[i % wide] as Vec, n, round, along, shades?.[k] ?? 1);
      });
    });
    for (let k = 0; k + 1 < ids.length; k++) {
      const [low, high] = [ids[k] as number[], ids[k + 1] as number[]];
      for (let i = 0; i < wide; i++) {
        const [a, b, c, d] = [low[i], low[i + 1], high[i + 1], high[i]] as [number, number, number, number];
        this.index.push(a, b, c, a, c, d);
      }
    }
    if (cap) this.face(rings[rings.length - 1] as readonly Vec[]);
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.position, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.normal, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new Float32BufferAttribute(this.color, 3));
    if (this.house.some((x) => x > 0)) g.setAttribute("house", new Float32BufferAttribute(this.house, 2));
    g.setIndex(this.index);
    return g;
  }
}
