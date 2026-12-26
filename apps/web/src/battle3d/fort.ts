import type { FieldStructure, FieldView } from "@atlas/battle/field";
import { createRng } from "@atlas/shared";
import { Group } from "three";
import type { Cutaway } from "./cutaway";
import { finish, Stock, type Town } from "./town";

type Flat = readonly [number, number];

/** Sharpened logs side by side, tied with two rails. */
function palisade(stock: Stock, seed: number, a: Flat, b: Flat, broken: boolean): void {
  const rng = createRng(seed);
  const r = (n: number) => rng.next() * n;
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [dx, dz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const n = Math.max(2, Math.round(long / 0.42));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const [x, z] = [a[0] + (b[0] - a[0]) * t + r(0.08), a[1] + (b[1] - a[1]) * t + r(0.08)];
    const tone = 0.8 + r(0.35);
    if (broken) {
      const luck = r(1);
      if (luck < 0.5)
        stock.planks.dye("#8d745a", tone).turned(
          x,
          0,
          z,
          [
            [0.2, -0.3],
            [0.19, 0.3 + r(0.7)],
            [0.02, 0.5 + r(0.8)],
          ],
          5,
        );
      else if (luck < 0.75)
        stock.planks.dye("#7c654d", tone).box(x + r(2) - 1, 0.05, z + r(2) - 1, 0.3, 0.26, 2.4, r(6.28));
      continue;
    }
    const high = 2.75 + r(0.35);
    stock.planks.dye("#8d745a", tone).turned(
      x,
      0,
      z,
      [
        [0.215, -0.3],
        [0.2, high],
        [0.02, high + 0.45],
      ],
      6,
    );
  }
  if (broken) return;
  const yaw = Math.atan2(-dz, dx);
  const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const y of [0.9, 2.1]) {
    for (const s of [-1, 1])
      stock.planks.dye("#6d5740").box(mx - dz * 0.24 * s, y, mz + dx * 0.24 * s, long, 0.16, 0.1, yaw);
  }
}

function gate(stock: Stock, seed: number, a: Flat, b: Flat, broken: boolean): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [dx, dz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const yaw = Math.atan2(-dz, dx);
  const wide = Math.min(5.2, long * 0.62);
  const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const at = (s: number, o = 0): Flat => [mx + dx * s - dz * o, mz + dz * s + dx * o];
  palisade(stock, seed, a, at(-wide / 2 - 0.5), broken);
  palisade(stock, seed + 1, at(wide / 2 + 0.5), b, broken);
  for (const s of [-1, 1]) {
    const [x, z] = at(s * (wide / 2 + 0.3));
    stock.planks.dye("#7a614a").box(x, 0, z, 0.75, broken ? 2.6 : 5.4, 0.75, yaw);
    if (!broken)
      stock.slate.dye("#ffffff").turned(
        x,
        5.4,
        z,
        [
          [0.85, -0.1],
          [0.02, 1.5],
        ],
        8,
      );
  }
  if (broken) {
    for (const s of [-1, 1]) {
      const [x, z] = at(s * wide * 0.3, 1.4);
      stock.planks.dye("#7c654d").box(x, 0.05, z, wide * 0.42, 0.22, 2.6, yaw + s * 0.4);
    }
    return;
  }
  stock.planks
    .dye("#7a614a")
    .box(mx, 3.7, mz, wide + 1, 0.45, 0.6, yaw)
    .box(mx, 4.6, mz, wide + 1, 0.3, 0.5, yaw);
  for (const s of [-1, 1]) {
    const [x, z] = at((s * wide) / 4);
    stock.planks.dye("#9a7f62").box(x, 0.1, z, wide / 2 - 0.06, 3.5, 0.24, yaw);
    for (const y of [0.7, 2.7]) stock.metal.dye("#5b5a58").box(x, y, z, wide / 2 - 0.2, 0.2, 0.34, yaw);
  }
}

/** A log tower with a covered platform for archers. */
function archerTower(stock: Stock, at: Flat, broken: boolean): void {
  const [x, z] = at;
  const w = 1.7;
  const high = broken ? 2.4 : 6.2;
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    stock.planks
      .dye("#7a614a")
      .box(x + sx * w * 0.82, 0, z + sz * w * 0.82, 0.38, high + (broken ? sx * 0.7 : 0), 0.38);
  }
  stock.stone.dye("#a2978a").box(x, 0, z, w * 2.3, 1.2, w * 2.3, 0, 0.9);
  if (broken) {
    for (let i = 0; i < 7; i++)
      stock.planks
        .dye("#6d5740")
        .box(x + Math.cos(i * 2.1) * 2, 0.1, z + Math.sin(i * 2.1) * 2, 0.3, 0.3, 2.6, i * 1.3);
    return;
  }
  for (const [dx, dz, yaw] of [
    [0, 1, 0],
    [0, -1, 0],
    [1, 0, Math.PI / 2],
    [-1, 0, Math.PI / 2],
  ] as const) {
    const [px, pz] = [x + dx * w * 0.86, z + dz * w * 0.86];
    stock.planks.dye("#8d745a").box(px, 1.2, pz, w * 1.7, 4.4, 0.14, yaw);
    stock.planks.dye("#a08a70").box(x + dx * (w + 0.45), 6.35, z + dz * (w + 0.45), w * 2 + 1.05, 1.05, 0.16, yaw);
  }
  stock.planks.dye("#97805f").box(x, 6.1, z, w * 2 + 1.1, 0.28, w * 2 + 1.1);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    stock.planks.dye("#7a614a").box(x + sx * (w + 0.35), 6.3, z + sz * (w + 0.35), 0.22, 2.7, 0.22);
  }
  stock.slate.dye("#ffffff").turned(
    x,
    8.9,
    z,
    [
      [3.35, -0.15],
      [1.9, 1.5],
      [0.7, 3],
      [0.03, 4],
    ],
    8,
  );
  stock.metal.dye("#c9a04e").turned(
    x,
    12.8,
    z,
    [
      [0.05, 0],
      [0.05, 0.4],
      [0.17, 0.58],
      [0.02, 1.1],
    ],
    6,
  );
}

function cannon(stock: Stock, at: Flat, broken: boolean): void {
  const [x, z] = at;
  // An earth bank with gabions, the gun looks over it.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    if (broken && i % 2) continue;
    stock.planks.dye("#94805f").turned(
      x + Math.cos(a) * 2.6,
      0,
      z + Math.sin(a) * 2.6,
      [
        [0.62, -0.1],
        [0.68, 0.6],
        [0.62, 1.25],
        [0.5, 1.3],
        [0.01, 1.32],
      ],
      8,
    );
  }
  if (broken) return;
  stock.planks.dye("#7a614a").box(x, 0.45, z, 0.9, 0.5, 2.4);
  for (const s of [-1, 1]) stock.planks.dye("#5f4a37").box(x + s * 0.62, 0, z + 0.3, 0.18, 1.25, 1.25);
  stock.metal.dye("#6a6358").box(x, 1, z - 0.6, 0.46, 0.46, 2.9);
  stock.metal.dye("#7d7568").box(x, 0.94, z - 1.95, 0.6, 0.6, 0.3);
}

/** A wolf pit: a dark hole, dug earth round it, pale fresh stakes in it. From above at night bare stakes look like people. */
function trap(stock: Stock, [x, z]: Flat): void {
  const round = (r: number, high: number, colour: string) =>
    stock.planks.dye(colour).turned(
      x,
      0,
      z,
      [
        [r, -0.1],
        [r, high],
        [0.01, high],
      ],
      16,
    );
  round(3.5, 0.05, "#5d4a37");
  round(2.9, 0.09, "#1c1612");
  for (let i = 0; i < 20; i++) {
    const a = i * 0.314 + (i % 3) * 0.05;
    const far = 3.2 + (i % 2) * 0.25;
    const clod = 0.42 + (i % 4) * 0.09;
    stock.planks
      .dye("#77604a", 0.85 + (i % 5) * 0.07)
      .box(x + Math.cos(a) * far, 0.12, z + Math.sin(a) * far, clod, 0.24, clod, a);
  }
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    const far = Math.sqrt((i + 0.4) / 13) * 2.4;
    stock.planks.dye("#d9bd8d", 0.9 + (i % 3) * 0.08).turned(
      x + Math.cos(a) * far,
      0,
      z + Math.sin(a) * far,
      [
        [0.17, -0.1],
        [0.14, 0.7],
        [0.01, 1.25],
      ],
      6,
    );
  }
}

const draw = (stock: Stock, s: FieldStructure, half: number, seed: number, broken: boolean) => {
  const a: Flat = [s.a.x / 100 - half, s.a.y / 100 - half];
  const b: Flat = [s.b.x / 100 - half, s.b.y / 100 - half];
  if (s.kind === "archer-tower" && !broken) {
    const [w, [x, z]] = [2.2, a];
    const ring: Flat[] = [
      [x - w, z - w],
      [x - w, z + w],
      [x + w, z + w],
      [x + w, z - w],
    ];
    stock.unit([ring], { rooms: false, left: 2.6 });
  }
  if (s.kind === "fence") palisade(stock, seed, a, b, broken);
  else if (s.kind === "gate") gate(stock, seed, a, b, broken);
  else if (s.kind === "archer-tower") archerTower(stock, a, broken);
  else if (s.kind === "cannon") cannon(stock, a, broken);
  else if (s.kind === "trap" && !broken) trap(stock, a);
};

/** Walls, gates and towers of the castle. A broken piece turns into ruins on its own. */
export class Fort {
  readonly group = new Group();
  private whole = new Map<string, Town>();
  private ruins = new Map<string, Town>();

  /** Resolves when everything is built. */
  async build(battle: FieldView, size: number): Promise<void> {
    const half = size / 200;
    let seed = 1;
    for (const s of battle.structures) {
      seed += 7;
      for (const broken of [false, true]) {
        const stock = new Stock();
        draw(stock, s, half, seed, broken);
        const made = await finish(stock);
        (broken ? this.ruins : this.whole).set(s.id, made);
        this.group.add(made.group);
      }
    }
    this.sync(battle);
  }

  /** Returns true when something has changed, and the baked shadows with it. */
  sync(battle: FieldView): boolean {
    let changed = false;
    const seen = new Map(battle.structures.map((s) => [s.id, s]));
    for (const [id, town] of this.whole) {
      const s = seen.get(id);
      const stands = s !== undefined && (s.kind === "trap" ? !s.spent : s.hp > 0);
      const ruin = this.ruins.get(id);
      if (town.group.visible !== stands) changed = true;
      town.group.visible = stands;
      if (ruin) ruin.group.visible = s !== undefined && !stands;
    }
    return changed;
  }

  /** The towers that can be opened. */
  *cutaways(): Generator<Cutaway> {
    for (const t of this.whole.values()) if (t.group.visible) yield t.cutaway;
  }

  dispose(): void {
    for (const t of [...this.whole.values(), ...this.ruins.values()]) t.dispose();
    this.group.removeFromParent();
  }
}
