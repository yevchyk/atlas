import type { HumanFrame } from "./human";
import { type LoftOptions, lerp, type MeshBuilder, type Skin, type V3 } from "./mesh";

/** A body that has grown instead of being born: roots wound round it, a hollow for a face, moss that hangs. */

const TAU = Math.PI * 2;
const sides = ["R", "L"] as const;
type J = (name: string) => number;
/** A point of a limb with its thickness. */
export interface LimbNode {
  p: V3;
  r: number;
  skin: Skin;
}
type TrunkRow = readonly [y: number, rx: number, front: number, back?: number, ...rest: unknown[]];

const wood = (f: HumanFrame, more: Partial<LoftOptions> = {}): LoftOptions => ({
  slot: "skin",
  tile: "mossy-bark",
  density: 1.5 / f.s,
  seg: 6,
  ...more,
});

/** Roots as thick as an arm climb the trunk and the limbs: no part of a tree is a smooth column. */
export function buildRoots(
  b: MeshBuilder,
  f: HumanFrame,
  trunk: { rows: readonly TrunkRow[]; skin: (y: number) => Skin },
  limbs: ReadonlyArray<readonly LimbNode[]>,
): void {
  const thick = f.s * Math.sqrt(f.build.bulk);
  const across = (y: number): readonly [number, number, number] => {
    const i = Math.max(
      1,
      trunk.rows.findIndex((row) => row[0] >= y),
    );
    const [low, high] = [trunk.rows[i - 1] as TrunkRow, trunk.rows[i] as TrunkRow];
    const t = Math.min(1, Math.max(0, (y - low[0]) / (high[0] - low[0])));
    return [lerp(low[1], high[1], t), lerp(low[2], high[2], t), lerp(low[3] ?? low[2], high[3] ?? high[2], t)];
  };
  b.part("roots", () =>
    b.detail(1, () => {
      const count = b.lod === 0 ? 8 : 5;
      const steps = b.lod === 0 ? 8 : 5;
      const [from, to] = [(trunk.rows[0] as TrunkRow)[0], (trunk.rows.at(-2) as TrunkRow)[0]];
      for (let i = 0; i < count; i++) {
        const turn = (i % 2 ? -1 : 1) * (0.8 + 0.4 * Math.sin(i * 2.1));
        b.tube(
          Array.from({ length: steps }, (_, k) => {
            const t = k / (steps - 1);
            const y = lerp(from, to, t);
            const [rx, front, back] = across(y);
            const a = (i / count) * TAU + 0.4 + turn * t + 0.2 * Math.sin(t * 7 + i);
            return {
              p: [Math.cos(a) * rx * 0.95, y, Math.sin(a) * (Math.sin(a) > 0 ? front : back) * 0.95] as V3,
              r: lerp(0.052, 0.026, t) * thick * (1 + 0.32 * Math.sin(t * 9 + i * 1.7)),
              skin: trunk.skin(y),
            };
          }),
          [0],
          wood(f, { slot: i % 3 === 2 ? "wood" : "skin" }),
        );
      }
      limbs.forEach((limb, l) => {
        for (const i of b.lod === 0 ? [0, 1, 2] : [0, 1]) {
          b.tube(
            limb.map(({ p, r, skin }, k) => {
              const a = (i / 3) * TAU + l + k * 0.5;
              return {
                p: [p[0] + Math.cos(a) * r * 0.75, p[1], p[2] + Math.sin(a) * r * 0.75] as V3,
                r: r * (0.42 + 0.14 * Math.sin(k * 2.3 + i * 2 + l)),
                skin,
              };
            }),
            [0],
            wood(f, { slot: i === 1 ? "wood" : "skin", seg: 5 }),
          );
        }
      });
    }),
  );
}

/** Feet that hold the ground: roots spread from the ankle and thin out. */
export function buildRootFeet(b: MeshBuilder, f: HumanFrame, j: J): void {
  const k = f.limb;
  for (const side of sides) {
    const x = (side === "R" ? -1 : 1) * f.hipX * 1.1;
    const foot: Skin = [j(`foot${side}`)];
    b.ball([x, 0.05 * k, 0.01 * k], [0.075 * k, 0.07 * k, 0.085 * k], foot, wood(f));
    const count = b.lod === 0 ? 7 : 5;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + (side === "R" ? 0.3 : 0);
      const long = (0.21 + 0.05 * Math.sin(i * 2.6)) * k;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      b.tube(
        [
          { p: [x + c * 0.03 * k, 0.13 * k, s * 0.03 * k], r: 0.036 * k },
          { p: [x + c * long * 0.45, 0.05 * k, s * long * 0.45], r: 0.03 * k },
          { p: [x + c * long * 0.8 - s * 0.02 * k, 0.014 * k, s * long * 0.8 + c * 0.02 * k], r: 0.018 * k },
          { p: [x + c * long, -0.004 * k, s * long], r: 0.003 * k },
        ],
        foot,
        wood(f, { seg: 5, slot: i % 3 ? "skin" : "wood" }),
      );
    }
  }
}

/** Fingers of a tree, in the frame of the hand: long, knotty and hooked. */
export function buildTwigs(b: MeshBuilder, f: HumanFrame, skin: Skin, size: number, out: 1 | -1): void {
  for (const [i, x] of [-0.028, -0.008, 0.014, 0.032].entries()) {
    const long = (0.2 + 0.04 * Math.sin(i * 2 + 1)) * size;
    b.tube(
      [
        { p: [x * size, -0.02 * size, 0.012 * size], r: 0.019 * size },
        { p: [x * 1.7 * size + out * 0.01 * size, -long * 0.42, 0.045 * size], r: 0.017 * size },
        { p: [x * 2 * size, -long * 0.8, 0.034 * size], r: 0.012 * size },
        { p: [x * 1.6 * size, -long, -0.03 * size], r: 0.002 * size },
      ],
      skin,
      { ...wood(f), density: 1.5, seg: 5, slot: i % 2 ? "bone" : "skin" },
    );
  }
}

/** A hollow in the trunk with two lights in it. In head units, like everything on a head. */
export function buildHollow(b: MeshBuilder, h: Skin): void {
  const bark: LoftOptions = { slot: "skin", tile: "mossy-bark", density: 0.35, seg: 6 };
  b.ball([0, -0.02, 0.62], [0.42, 0.62, 0.36], h, { slot: "dark", seg: 9 });
  b.detail(1, () => {
    const rim = Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10) * TAU + Math.PI / 2;
      return {
        p: [Math.cos(a) * 0.48, -0.02 + Math.sin(a) * 0.72, 0.82 - 0.12 * Math.abs(Math.cos(a))] as V3,
        r: 0.13,
      };
    });
    b.tube(rim, h, { ...bark, up: [0, 0, 1] });
  });
  for (const x of [-1, 1]) b.ball([x * 0.17, 0.1, 0.96], [0.075, 0.07, 0.05], h, { slot: "glow", seg: 6 });
}

/** A trunk broken by a storm instead of a crown, with two dead branches. In head units. */
export function buildStump(b: MeshBuilder, h: Skin): void {
  const bark: LoftOptions = { slot: "skin", tile: "mossy-bark", density: 0.35, seg: 6 };
  b.column(
    [
      [-1.25, 1.02, 0.86, 1.0, -0.06],
      [-0.5, 0.92, 0.72, 0.98, -0.06],
      [0.3, 0.9, 0.74, 0.96, -0.08],
      [0.95, 0.84, 0.76, 0.86, -0.08],
    ],
    h,
    { ...bark, seg: 11 },
  );
  const count = b.lod === 2 ? 5 : 9;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + 0.2;
    const [c, s] = [Math.cos(a) * 0.68, Math.sin(a) * 0.68 - 0.08];
    const tall = 1.45 + 0.42 * Math.sin(i * 2.4) + 0.25 * Math.sin(i * 5.1);
    b.tube(
      [
        { p: [c, 0.55, s], r: 0.3 },
        { p: [c * 1.06, 1.05, s * 1.06], r: 0.2 },
        { p: [c * 1.16, tall, s * 1.16], r: 0.02 },
      ],
      h,
      { ...bark, slot: i % 3 ? "skin" : "wood", seg: 5 },
    );
  }
  for (const x of [-1, 1]) {
    const beam: V3[] = [
      [x * 0.7, 0.35, -0.1],
      [x * 1.35, 0.72, -0.05],
      [x * 1.95, 0.8 + x * 0.12, 0.1],
      [x * 2.6, 1.3 + x * 0.2, 0.0],
    ];
    b.tube(
      beam.map((p, i) => ({ p, r: [0.24, 0.18, 0.12, 0.02][i] as number })),
      h,
      { ...bark, slot: "bone", up: [0, 1, 0] },
    );
    b.detail(1, () => {
      for (const [from, tip] of [
        [1, [x * 1.5, 1.6, 0.2]],
        [2, [x * 2.5, 0.55, 0.35]],
      ] as Array<[number, V3]>) {
        b.tube(
          [
            { p: beam[from] as V3, r: 0.11 },
            { p: tip, r: 0.015 },
          ],
          h,
          { ...bark, slot: "bone", seg: 5 },
        );
      }
    });
  }
}

/** A cushion of moss with wet threads hanging from its edge. */
export function buildMoss(
  b: MeshBuilder,
  at: V3,
  r: V3,
  skin: Skin,
  o: { long: number; threads: number; size: number; pale?: boolean },
): void {
  b.ball(at, r, skin, { slot: o.pale ? "cloth2" : "hair", tile: "moss", density: 3.2 / o.size, seg: 8 });
  const count = b.lod === 0 ? o.threads : Math.ceil(o.threads / 2);
  b.tufts(
    Array.from({ length: count }, (_, i) => {
      const a = i * 2.4 + at[0] * 3;
      const ring = 0.75 + 0.25 * Math.sin(i * 1.7);
      const [c, s] = [Math.cos(a) * ring, Math.sin(a) * ring];
      const long = o.long * (0.55 + 0.45 * Math.sin(i * 2.9) ** 2);
      return {
        p: [at[0] + c * r[0], at[1] - r[1] * 0.15, at[2] + s * r[2]] as V3,
        to: [at[0] + c * r[0] * 1.12, at[1] - r[1] * 0.4 - long, at[2] + s * r[2] * 1.12] as V3,
        r: Math.min(r[0], r[2]) * (b.lod === 0 ? 0.22 : 0.34),
      };
    }),
    skin,
    { slot: o.pale ? "hair" : "cloth2", tile: "moss", density: 3.2 / o.size },
  );
}
