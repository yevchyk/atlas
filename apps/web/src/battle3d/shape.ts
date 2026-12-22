import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";

export type Vec = readonly [number, number, number];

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

  get triangles(): number {
    return this.index.length / 3;
  }

  /** Colour of the faces that follow, over the texture. */
  dye(color: string, lightness = 1): this {
    tint.set(color).multiplyScalar(lightness);
    this.paint = [tint.r, tint.g, tint.b];
    return this;
  }

  private vertex(p: Vec, n: Vector3, tu: number, tv: number, shade: number): number {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(tu, tv);
    this.color.push(this.paint[0] * shade, this.paint[1] * shade, this.paint[2] * shade);
    return this.position.length / 3 - 1;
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

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.position, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.normal, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    return g;
  }
}
