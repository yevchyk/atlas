import type { SlotId, TileId } from "./materials";
import { lerp, type MeshBuilder, mix3, type Skin, type V3 } from "./mesh";
import type { Rig } from "./rig";

/** A pair of wings: shoulder → wrist → tip on each side, resting spread out flat. */
export interface WingFrame {
  prefix: string;
  parent: string;
  /** Where the right-hand-side (+X) wing grows from. */
  root: V3;
  /** Length of one wing. */
  length: number;
  /** Depth of the wing at the body. */
  chord: number;
}

export function wingRig(rig: Rig, w: WingFrame): void {
  for (const [side, x] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const p = (along: number, up: number, z: number): V3 => [
      x * (w.root[0] + along * w.length),
      w.root[1] + up * w.length,
      w.root[2] + z * w.chord,
    ];
    rig.add(`${w.prefix}wing${side}`, w.parent, p(0, 0, 0));
    rig.add(`${w.prefix}wrist${side}`, `${w.prefix}wing${side}`, p(0.42, 0.05, 0.28));
    rig.add(`${w.prefix}tip${side}`, `${w.prefix}wrist${side}`, p(0.74, 0.02, 0.1));
  }
}

/** What a feathered wing is painted with: long flight feathers under short covers. */
export interface Plumage {
  flight: SlotId;
  covers: SlotId;
  /** `owl`: pale bars across every feather, in the trim colour. */
  tile: Extract<TileId, "plume" | "owl">;
}

/** Skin between finger bones when there is no plumage. */
export function buildWings(b: MeshBuilder, rig: Rig, w: WingFrame, plumage: Plumage | null): void {
  const kind = plumage ? "feather" : "membrane";
  for (const [side, x] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const root: Skin = [rig.index(w.parent), rig.index(`${w.prefix}wing${side}`), 0.6];
    const arm = rig.index(`${w.prefix}wing${side}`);
    const wrist = rig.index(`${w.prefix}wrist${side}`);
    const tip = rig.index(`${w.prefix}tip${side}`);
    const at = (along: number, up: number, z: number): V3 => [
      x * (w.root[0] + along * w.length),
      w.root[1] + up * w.length,
      w.root[2] + z * w.chord,
    ];
    /** The front edge of the wing, 0 = body, 1 = tip. */
    const lead = (t: number): V3 =>
      t < 0.42
        ? mix3(at(0, 0, 0), at(0.42, 0.05, 0.28), t / 0.42)
        : t < 0.74
          ? mix3(at(0.42, 0.05, 0.28), at(0.74, 0.02, 0.1), (t - 0.42) / 0.32)
          : mix3(at(0.74, 0.02, 0.1), at(1, -0.02, -0.28), (t - 0.74) / 0.26);
    const skinAt = (t: number): Skin => {
      if (t < 0.1) return root;
      if (t < 0.36) return [arm];
      if (t < 0.48) return [arm, wrist, (t - 0.36) / 0.12];
      if (t < 0.68) return [wrist];
      if (t < 0.8) return [wrist, tip, (t - 0.68) / 0.12];
      return [tip];
    };
    b.part(`wings.${kind}`, () => {
      const bone = w.length * 0.022;
      b.tube(
        [0, 0.2, 0.42, 0.58, 0.74, 0.88, 1].map((t) => ({
          p: lead(t),
          r: lerp(bone * (plumage ? 1.5 : 1.9), bone * 0.4, t),
          skin: skinAt(t),
        })),
        root,
        plumage
          ? { slot: plumage.covers, tile: "moss", density: 6 / w.length, seg: 7, up: [0, 1, 0] }
          : { slot: "skin", tile: "scales", density: 3, seg: 7, up: [0, 1, 0] },
      );
      if (!plumage) {
        // Skin stretched between finger bones, with a scalloped rear edge.
        const n = b.lod === 0 ? 13 : b.lod === 1 ? 9 : 5;
        const rear = (t: number) => {
          const scallop = Math.abs(Math.sin(t * Math.PI * 4)) * 0.16;
          return lerp(-1.0, -0.42, t ** 1.4) + scallop;
        };
        b.sheet(
          [0, 0.35, 0.7, 1].map((k) => ({
            points: Array.from({ length: n }, (_, i) => {
              const t = i / (n - 1);
              const front = lead(t);
              const back: V3 = [front[0], front[1] - 0.02 * w.length, w.root[2] + rear(t) * w.chord];
              const p = mix3(front, back, k);
              return [p[0], p[1] - Math.sin(k * Math.PI) * 0.035 * w.length, p[2]] as V3;
            }),
            skin: Array.from({ length: n }, (_, i) => skinAt(i / (n - 1))),
          })),
          { slot: "cloth", tile: "membrane", density: 1.4 / Math.sqrt(w.chord) },
        );
        b.detail(1, () => {
          for (const t of [0.42, 0.58, 0.76]) {
            const from = lead(t);
            const to: V3 = [
              from[0] + x * 0.03 * w.length,
              from[1] - 0.02 * w.length,
              w.root[2] + (rear(t) - 0.06) * w.chord,
            ];
            b.tube(
              [
                { p: from, r: bone * 0.9 },
                { p: mix3(from, to, 0.5), r: bone * 0.6 },
                { p: to, r: bone * 0.12 },
              ],
              skinAt(t),
              { slot: "skin", tile: "scales", density: 3, seg: 5, up: [0, 1, 0] },
            );
          }
          const claw = lead(0.42);
          b.tube(
            [
              { p: claw, r: bone * 0.9 },
              { p: [claw[0], claw[1] + 0.03 * w.length, claw[2] + 0.12 * w.chord], r: bone * 0.1 },
            ],
            skinAt(0.42),
            { slot: "bone", seg: 5 },
          );
        });
        return;
      }
      if (b.lod === 2) {
        b.sheet(
          [0, 1].map((k) => ({
            points: [0, 0.3, 0.6, 1].map((t) => {
              const front = lead(t);
              return [front[0], front[1], lerp(front[2], w.root[2] - lerp(0.75, 1.05, t) * w.chord, k)] as V3;
            }),
            skin: [0, 0.3, 0.6, 1].map(skinAt),
          })),
          { slot: plumage.flight, tile: plumage.tile, wrap: [10, 1] },
        );
        return;
      }
      /** A row of feathers, each one a blade with a round end that droops a little. */
      const row = (o: {
        count: number;
        from: number;
        to: number;
        long: (t: number) => number;
        wide: number;
        /** How high over the wing the row lies, and where on the arm it grows: 0 on the front edge. */
        lift: number;
        back: number;
        slot: SlotId;
      }) => {
        for (let i = 0; i < o.count; i++) {
          const t = lerp(o.from, o.to, i / (o.count - 1));
          const base = lead(t);
          const fan = lerp(0.02, 0.95, Math.max(0, (t - 0.35) / 0.65) ** 1.5);
          const l = o.long(t) * w.chord;
          const dir: V3 = [x * Math.sin(fan), 0, -Math.cos(fan)];
          const across: V3 = [dir[2] * -1, 0, dir[0]];
          const half = o.wide * w.length * (1 + 0.12 * Math.sin(i * 2.7));
          const ragged = l * (1 + 0.05 * Math.sin(i * 1.9));
          const point = (k: number, s: number): V3 => {
            const along = o.back * w.chord + ragged * k;
            return [
              base[0] + dir[0] * along + across[0] * half * s,
              base[1] + (o.lift - 0.0024 * i) * w.length - (0.05 * k * k + 0.012 * s * s) * w.length,
              base[2] + dir[2] * along + across[2] * half * s,
            ];
          };
          const blade =
            b.lod === 0
              ? [
                  [0, 0.6],
                  [0.3, 0.95],
                  [0.78, 1],
                  [0.94, 0.68],
                  [1, 0.2],
                ]
              : [
                  [0, 0.7],
                  [0.75, 1],
                  [1, 0.35],
                ];
          b.sheet(
            blade.map(([k, half]) => ({
              points: [point(k as number, -(half as number)), point(k as number, half as number)],
              skin: skinAt(t),
            })),
            { slot: o.slot, tile: plumage.tile, wrap: [1, 1] },
          );
        }
      };
      const n = b.lod === 0 ? 15 : 9;
      const wide = b.lod === 0 ? 0.046 : 0.072;
      const { flight, covers } = plumage;
      row({
        count: n,
        from: 0.05,
        to: 1,
        long: (t) => lerp(0.85, 1.35, t ** 0.7),
        wide,
        lift: 0,
        back: 0,
        slot: flight,
      });
      const middle = { from: 0.04, to: 0.92, wide: wide * 1.2, lift: 0.016, back: 0 };
      row({ ...middle, count: Math.ceil(n * 0.75), long: () => 0.56, slot: covers });
      b.detail(0, () => {
        row({
          count: 13,
          from: 0.02,
          to: 0.96,
          long: () => 0.3,
          wide: wide * 1.15,
          lift: 0.036,
          back: -0.06,
          slot: covers,
        });
      });
    });
  }
}
