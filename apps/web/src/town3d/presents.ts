import { Group, type Raycaster, Vector3 } from "three";
import type { Puffs } from "../battle3d/puffs";
import type { Vec } from "../battle3d/shape";
import { sound } from "../sound/player";
import { lantern } from "./kit";
import type { Land } from "./land";
import { drop, type Extras, type Paints, Stuff } from "./paints";
import { table } from "./plan";
import { ball, board } from "./things";

/** Presents of guests, content/castle/presents.json, and the table in the yard they stand on. */

const TAU = Math.PI * 2;
/** Like the things of the green, everything here is a little bigger than in life. */
const scale = 1.3;
/** The top of the table, metres before the scale. */
const top = 0.98;
/** From the middle of the front row: the latest present is the closest to the eye. */
const spots: ReadonlyArray<readonly [x: number, z: number]> = [
  [0, 0.3],
  [1.12, 0.26],
  [-1.12, 0.28],
  [0.56, -0.32],
  [-0.56, -0.32],
  [1.55, -0.34],
];
/** Seconds a present takes to come down on the table. */
const falling = 0.42;

function apples(s: Stuff): void {
  const wicker = "#b58a52";
  s.logs.dye(wicker, 0.8).turned(
    0,
    0,
    0,
    [
      [0, 0.02],
      [0.27, 0.02],
      [0.36, 0.3],
    ],
    12,
  );
  for (const [y, r] of [
    [0.05, 0.285],
    [0.12, 0.31],
    [0.19, 0.333],
    [0.26, 0.356],
    [0.315, 0.375],
  ] as const) {
    s.logs.dye(wicker, 0.9 + ((y * 10) % 0.2));
    for (let i = 0; i < 12; i++) {
      const [a, b] = [(i / 12) * TAU, ((i + 1) / 12) * TAU];
      s.logs.rod([Math.sin(a) * r, y, Math.cos(a) * r], [Math.sin(b) * r, y, Math.cos(b) * r], 0.036, 0.036, 5);
    }
  }
  const arc = Array.from({ length: 9 }, (_, i): Vec => {
    const a = (i / 8) * Math.PI;
    return [Math.cos(a) * 0.36, 0.3 + Math.sin(a) * 0.5, 0];
  });
  s.logs.dye("#9a7341");
  for (let i = 0; i < 8; i++) s.logs.rod(arc[i] as Vec, arc[i + 1] as Vec, 0.034, 0.034, 5);
  const skins = ["#c62f27", "#d5402c", "#c9a13a", "#b8261f", "#d64a30", "#8ea23c"];
  const heap: Vec[] = [
    [0.19, 0.33, 0.12],
    [-0.02, 0.34, 0.22],
    [-0.2, 0.33, 0.08],
    [-0.12, 0.33, -0.17],
    [0.12, 0.33, -0.18],
    [0.03, 0.47, 0.03],
  ];
  heap.forEach(([x, y, z], i) => {
    ball(s.cloth.dye(skins[i % skins.length] as string), x, y, z, 0.125, 9);
    s.logs.dye("#4b3524").rod([x, y + 0.1, z], [x + 0.02, y + 0.18, z], 0.014, 0.01, 4);
    if (i % 2) return;
    s.cloth.dye("#5c8a3a").face([
      [x, y + 0.13, z],
      [x + 0.08, y + 0.11, z + 0.05],
      [x + 0.17, y + 0.17, z + 0.03],
      [x + 0.07, y + 0.16, z - 0.04],
    ]);
  });
}

function loaf(s: Stuff): void {
  // A towel under it, with a red border on both ends.
  const cloth = (x0: number, x1: number, dye: string, y: number) =>
    s.cloth.dye(dye).face([
      [x0, y, 0.5],
      [x1, y, 0.5],
      [x1, y, -0.4],
      [x0, y, -0.4],
    ]);
  cloth(-0.5, 0.5, "#f1e8d6", 0.012);
  for (const k of [-1, 1]) {
    cloth(k * 0.44 - 0.025, k * 0.44 + 0.025, "#b3261f", 0.017);
    cloth(k * 0.37 - 0.01, k * 0.37 + 0.01, "#b3261f", 0.017);
  }
  s.cloth.dye("#b06a28").turned(
    0,
    0.01,
    0,
    [
      [0.3, 0],
      [0.38, 0.07],
      [0.385, 0.17],
      [0.32, 0.27],
      [0.18, 0.335],
      [0, 0.355],
    ],
    16,
  );
  // A plait around the crown, small birds of dough on it.
  for (let i = 0; i < 16; i++) {
    const [a, b] = [(i / 16) * TAU, ((i + 1) / 16) * TAU];
    const [r0, r1] = [i % 2 ? 0.27 : 0.32, i % 2 ? 0.32 : 0.27];
    s.cloth
      .dye(i % 2 ? "#d79a4c" : "#c98438")
      .rod([Math.sin(a) * r0, 0.29, Math.cos(a) * r0], [Math.sin(b) * r1, 0.3, Math.cos(b) * r1], 0.05, 0.05, 6);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.4;
    ball(s.cloth.dye("#e2ab5f"), Math.sin(a) * 0.14, 0.37, Math.cos(a) * 0.14, 0.055, 7);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    ball(s.cloth.dye("#c3231d"), Math.sin(a) * 0.045, 0.4 + (i % 2) * 0.03, Math.cos(a) * 0.045, 0.034, 6);
  }
  for (const a of [0.5, 2.6, 4.7])
    s.cloth.dye("#567f35").face([
      [Math.sin(a) * 0.04, 0.385, Math.cos(a) * 0.04],
      [Math.sin(a - 0.35) * 0.14, 0.41, Math.cos(a - 0.35) * 0.14],
      [Math.sin(a) * 0.22, 0.4, Math.cos(a) * 0.22],
      [Math.sin(a + 0.35) * 0.14, 0.41, Math.cos(a + 0.35) * 0.14],
    ]);
}

function sunflowers(s: Stuff): void {
  s.plaster.dye("#a5562f").turned(
    0,
    0,
    0,
    [
      [0, 0.01],
      [0.17, 0.01],
      [0.255, 0.16],
      [0.24, 0.3],
      [0.14, 0.42],
      [0.175, 0.5],
    ],
    14,
  );
  s.plaster.dye("#eadfc6").turned(
    0,
    0,
    0,
    [
      [0.258, 0.17],
      [0.262, 0.205],
      [0.255, 0.235],
    ],
    14,
  );
  const heads: ReadonlyArray<readonly [turn: number, out: number, high: number, big: number]> = [
    [0, 0.1, 1.18, 0.25],
    [1.15, 0.3, 0.98, 0.21],
    [-1.05, 0.32, 1.02, 0.22],
    [2.6, 0.22, 1.12, 0.2],
    [-2.5, 0.2, 0.92, 0.19],
  ];
  for (const [turn, out, high, big] of heads) {
    const [x, z] = [Math.sin(turn) * out, Math.cos(turn) * out];
    s.cloth.dye("#4e7434").rod([x * 0.2, 0.42, z * 0.2], [x, high, z], 0.022, 0.018, 5);
    // The flower looks out of the jug and a little up: across, up along it, and where it looks.
    const [sin, cos, up] = [Math.sin(turn), Math.cos(turn), 0.32];
    const long = Math.hypot(1, up);
    const at = (a: number, r: number, off = 0): Vec => {
      const [u, w] = [Math.cos(a) * r, Math.sin(a) * r];
      return [
        x + cos * u - (sin * up * w) / long + (sin * off) / long,
        high + w / long + (up * off) / long,
        z - sin * u - (cos * up * w) / long + (cos * off) / long,
      ];
    };
    for (const [n, far, wide, dye, off] of [
      [11, 1, 0.3, "#d99a1e", 0.02],
      [11, 0.88, 0.27, "#f0ba35", 0.035],
    ] as const) {
      s.cloth.dye(dye);
      for (let i = 0; i < n; i++) {
        const a = ((i + (off > 0.03 ? 0.5 : 0)) / n) * TAU;
        const petal = [
          at(a, big * 0.36, off),
          at(a - wide * 0.8, big * 0.72 * far, off),
          at(a, big * far, off),
          at(a + wide * 0.8, big * 0.72 * far, off),
        ];
        s.cloth.face(petal).face([...petal].reverse());
      }
    }
    const disc = Array.from({ length: 10 }, (_, i) => at((i / 10) * TAU, big * 0.44, 0.05));
    s.cloth.dye("#4a2d18").face(disc);
    s.cloth.dye("#6e4522").face(Array.from({ length: 8 }, (_, i) => at((i / 8) * TAU, big * 0.2, 0.056)));
    s.cloth.dye("#4e7434").face(Array.from({ length: 8 }, (_, i) => at((-i / 8) * TAU, big * 0.4, 0.005)));
    const leaf: Vec[] = [
      [x * 0.55, 0.62, z * 0.55],
      [x * 0.55 + cos * 0.12 + sin * 0.05, 0.7, z * 0.55 - sin * 0.12 + cos * 0.05],
      [x * 0.55 + cos * 0.26 + sin * 0.08, 0.64, z * 0.55 - sin * 0.26 + cos * 0.08],
      [x * 0.55 + cos * 0.12, 0.58, z * 0.55 - sin * 0.12],
    ];
    s.cloth
      .dye("#5f8a3c")
      .face(leaf)
      .face([...leaf].reverse());
  }
}

function pumpkin(s: Stuff): void {
  const ribs = 9;
  const sides = ribs * 4;
  const ring = (y: number, r: number): Vec[] =>
    Array.from({ length: sides }, (_, i): Vec => {
      const a = (i / sides) * TAU;
      const far = r * (0.9 + 0.1 * Math.abs(Math.cos((a * ribs) / 2)) ** 0.6);
      return [Math.sin(a) * far, y, Math.cos(a) * far];
    });
  s.cloth
    .dye("#dc7426")
    .loft(
      [
        ring(0.01, 0.2),
        ring(0.05, 0.34),
        ring(0.16, 0.45),
        ring(0.3, 0.47),
        ring(0.44, 0.4),
        ring(0.53, 0.25),
        ring(0.545, 0.1),
        ring(0.5, 0.02),
      ],
      true,
    );
  s.logs
    .dye("#75813f")
    .rod([0, 0.48, 0], [0.03, 0.63, 0.02], 0.055, 0.04, 6)
    .rod([0.03, 0.62, 0.02], [0.13, 0.7, 0.05], 0.042, 0.05, 6);
  const leaf: Vec[] = [
    [-0.02, 0.56, 0.03],
    [0.06, 0.6, 0.22],
    [-0.08, 0.56, 0.36],
    [-0.24, 0.57, 0.24],
    [-0.2, 0.58, 0.08],
  ];
  s.cloth
    .dye("#648a3b")
    .face(leaf)
    .face([...leaf].reverse());
  // The tendril curls.
  let last: Vec = [0.02, 0.58, 0];
  for (let i = 1; i <= 10; i++) {
    const a = i * 0.9;
    const next: Vec = [0.05 + i * 0.03, 0.6 + Math.sin(a) * 0.05, -0.05 + Math.cos(a) * 0.05];
    s.logs.dye("#7d8c42").rod(last, next, 0.012, 0.012, 4);
    last = next;
  }
}

export const presents: Record<string, (s: Stuff) => void> = { apples, loaf, sunflowers, pumpkin };

/** A long table of boards on trestles, with a towel across it and a lantern at its end. */
function buildTable(s: Stuff): void {
  const [half, deep] = [2, 0.74];
  for (const k of [-1, 1]) {
    const x = k * 1.45;
    for (const z of [-1, 1]) s.logs.dye("#7b6248").rod([x, -0.25, z * 0.72], [x, top - 0.08, z * 0.24], 0.085, 0.07, 6);
    s.logs.rod([x, 0.42, -0.5], [x, 0.42, 0.5], 0.055, 0.055, 6);
    s.logs.rod([x, top - 0.14, -0.66], [x, top - 0.14, 0.66], 0.07, 0.07, 6);
  }
  s.logs.dye("#6f5d4a").rod([-1.45, 0.42, 0], [1.45, 0.42, 0], 0.05, 0.05, 6);
  for (let i = 0; i < 4; i++) {
    const z = -deep + (i + 0.5) * (deep / 2);
    s.planks
      .dye(["#a98558", "#9c7849", "#b08c60", "#a17d50"][i] as string)
      .box(((i % 2) - 0.5) * 0.08, top - 0.08, z, half * 2, 0.08, deep / 2 - 0.02);
  }
  // The towel hangs over the front edge and shows its embroidery.
  const y = top + 0.008;
  s.cloth.dye("#f3ebdb").face([
    [-0.62, y, deep + 0.03],
    [0.62, y, deep + 0.03],
    [0.62, y, -deep],
    [-0.62, y, -deep],
  ]);
  const hem = (x0: number, x1: number, y0: number, y1: number, dye: string, off = 0) =>
    s.cloth.dye(dye).face([
      [x0, y0, deep + 0.034 + off],
      [x1, y0, deep + 0.034 + off],
      [x1, y1, deep + 0.034 + off],
      [x0, y1, deep + 0.034 + off],
    ]);
  hem(-0.62, 0.62, 0.42, y, "#f3ebdb");
  for (const [low, high] of [
    [0.47, 0.5],
    [0.72, 0.75],
  ] as const)
    hem(-0.62, 0.62, low, high, "#b3261f", 0.004);
  for (let i = 0; i < 5; i++) {
    const [x, m] = [-0.48 + i * 0.24, 0.61];
    s.cloth.dye(i % 2 ? "#2b2320" : "#b3261f").face([
      [x, m - 0.085, deep + 0.04],
      [x + 0.085, m, deep + 0.04],
      [x, m + 0.085, deep + 0.04],
      [x - 0.085, m, deep + 0.04],
    ]);
  }
  board(
    s.planks.dye("#8c6b48"),
    [
      [-1.7, 0.5, 1.5],
      [1.7, 0.5, 1.5],
      [1.7, 0.5, 1.14],
      [-1.7, 0.5, 1.14],
    ],
    [0, -0.07, 0],
  );
  for (const k of [-1, 1])
    for (const z of [1.2, 1.44]) s.logs.dye("#6f5d4a").rod([k * 1.4, -0.2, z], [k * 1.4, 0.45, z], 0.05, 0.05, 5);
  s.logs.dye("#6f5d4a").rod([-2.2, -0.3, -0.5], [-2.2, 1.75, -0.5], 0.08, 0.06, 6);
  s.logs.rod([-2.2, 1.7, -0.5], [-1.86, 1.86, -0.5], 0.045, 0.04, 5);
  // The lanterns of the path already light the table: this one is only to be seen.
  lantern(s, -1.86, 1.45, -0.5, 0.45);
}

/** The table comes into the yard with the first present and goes away with the last one. */
export class Presents {
  readonly group = new Group();
  private list: readonly string[] = [];
  private table: { body: Group; stuff: Stuff } | null = null;
  private bodies: Group[] = [];
  /** Seconds since the front present was left; the others stand still. */
  private age = falling;
  private readonly at: Vector3;
  /** Everything stands: the shadows can be drawn. */
  onSettled: (() => void) | null = null;

  constructor(
    land: Land,
    private readonly paints: Paints,
  ) {
    this.at = new Vector3(table.x, land.heightAt(table.x, table.z), table.z);
    this.group.position.copy(this.at);
    this.group.rotation.y = table.yaw;
    this.group.scale.setScalar(scale);
  }

  /** What stands on the table, the latest first. `live`: the first one comes down before everybody's eyes. */
  set(list: readonly string[], live: boolean): boolean {
    const known = list.filter((id) => presents[id]).slice(0, spots.length);
    if (known.join() === this.list.join()) return false;
    this.list = known;
    for (const b of this.bodies) drop(b);
    this.bodies = [];
    if (known.length === 0) {
      if (this.table) drop(this.table.body);
      this.table = null;
      return true;
    }
    if (!this.table) {
      const stuff = new Stuff();
      buildTable(stuff);
      for (const l of stuff.extras.lamps) l.at = [l.at[0] * scale, l.at[1] * scale, l.at[2] * scale];
      this.table = { body: this.paints.build(stuff), stuff };
      this.group.add(this.table.body);
    }
    this.bodies = known.map((id, i) => {
      const s = new Stuff();
      (presents[id] as (s: Stuff) => void)(s);
      const body = this.paints.build(s);
      const [x, z] = spots[i] as readonly [number, number];
      body.position.set(x, top + 0.01, z);
      body.rotation.y = ((i * 37) % 11) / 11 - 0.45;
      this.group.add(body);
      return body;
    });
    this.age = live ? 0 : falling;
    return true;
  }

  /** The lantern of the table, for `Life`. */
  get extras(): Extras {
    return this.table?.stuff.extras ?? new Stuff().extras;
  }
  get where(): { x: number; y: number; z: number; yaw: number } {
    return { x: this.at.x, y: this.at.y, z: this.at.z, yaw: table.yaw };
  }

  hit(ray: Raycaster, thick: number): boolean {
    if (!this.table) return false;
    const [cos, sin] = [Math.cos(table.yaw), Math.sin(table.yaw)];
    const end = (k: number) => new Vector3(this.at.x + cos * k, this.at.y + 1.4, this.at.z - sin * k);
    const on = new Vector3();
    const off = Math.sqrt(ray.ray.distanceSqToSegment(end(-2.2), end(2.2), undefined, on));
    return off < Math.max(1.1, on.distanceTo(ray.ray.origin) * thick);
  }

  update(dt: number, puffs: Puffs): void {
    const [first] = this.bodies;
    if (!first || this.age >= falling + 0.3) return;
    const before = this.age;
    this.age += dt;
    const t = Math.min(1, this.age / falling);
    first.position.y = top + 0.01 + (1 - t * t) * 1.5;
    const give = this.age > falling ? Math.sin(Math.min(1, (this.age - falling) / 0.28) * Math.PI) * 0.12 : 0;
    first.scale.set(1 + give * 0.7, 1 - give, 1 + give * 0.7);
    if (before < falling && this.age >= falling) {
      sound.play("blow", { volume: 0.4, rate: 1.1 });
      const p = first.getWorldPosition(new Vector3());
      puffs.burst("spark", 12, p.x, p.y + 0.5, p.z, 2, 0.9);
      this.onSettled?.();
    }
  }

  dispose(): void {
    for (const b of this.bodies) drop(b);
    if (this.table) drop(this.table.body);
  }
}
