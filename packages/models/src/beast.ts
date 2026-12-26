import type { BeastBuild, BirdBuild } from "@atlas/shared";
import type { SlotId, TileId } from "./materials";
import {
  type LoftOptions,
  lerp,
  type MeshBuilder,
  mix3,
  place,
  type Ring,
  type Skin,
  type Tint,
  type V3,
  vec,
} from "./mesh";
import type { Rig } from "./rig";
import { buildWings, type Plumage, type WingFrame, wingRig } from "./wings";

type Species = BeastBuild["species"];
/** One slice of the trunk: [z, y, half-width, up, down] in metres of the real animal. */
type Slice = readonly [number, number, number, number, number];

interface Anatomy {
  trunk: readonly Slice[];
  /** Hip and shoulder joints: x, y, z; then the hock/knee height and z shift; radii of the leg. */
  hind: { hip: V3; hock: readonly [y: number, z: number]; r: readonly [number, number, number, number] };
  fore: { hip: V3; hock: readonly [y: number, z: number]; r: readonly [number, number, number, number] };
  neck: { from: V3; to: V3; r0: readonly [number, number]; r1: readonly [number, number] };
  /** Head length, half-width, half-height at the cheeks, muzzle share, pitch (down is positive). */
  head: { length: number; w: number; h: number; muzzle: number; pitch: number };
  ears: readonly [length: number, width: number, spread: number];
  roundEars?: boolean;
  /** Colouring: how much of the dark hair colour on the back and legs, of the pale bone colour below. */
  pattern: { back: number; legs: number; belly: number; muzzle: number; patches?: number };
  tail: { from: V3; to: V3; r: readonly [number, number]; hair: number };
  foot: "hoof" | "paw";
  footSize: number;
  coat: TileId;
  /** Metres of fur, hair or plates standing on the neck. */
  mane: number;
}

const anatomy: Record<Species, Anatomy> = {
  horse: {
    trunk: [
      [-0.82, 1.24, 0.05, 0.05, 0.05],
      [-0.76, 1.24, 0.19, 0.2, 0.2],
      [-0.55, 1.2, 0.285, 0.31, 0.31],
      [-0.25, 1.17, 0.275, 0.28, 0.32],
      [0.08, 1.14, 0.3, 0.27, 0.35],
      [0.36, 1.18, 0.27, 0.34, 0.36],
      [0.58, 1.2, 0.225, 0.28, 0.3],
      [0.74, 1.2, 0.13, 0.17, 0.18],
      [0.79, 1.2, 0.03, 0.04, 0.04],
    ],
    hind: { hip: [0.17, 1.12, -0.52], hock: [0.56, -0.16], r: [0.19, 0.075, 0.05, 0.045] },
    fore: { hip: [0.16, 1.0, 0.46], hock: [0.54, 0.0], r: [0.14, 0.068, 0.046, 0.042] },
    neck: { from: [0, 1.3, 0.56], to: [0, 1.9, 0.98], r0: [0.15, 0.29], r1: [0.085, 0.145] },
    head: { length: 0.6, w: 0.105, h: 0.155, muzzle: 0.62, pitch: 0.85 },
    ears: [0.15, 0.04, 0.3],
    pattern: { back: 0.12, legs: 0.85, belly: 0, muzzle: -0.6 },
    tail: { from: [0, 1.36, -0.76], to: [0, 0.55, -1.04], r: [0.05, 0.1], hair: 1 },
    foot: "hoof",
    footSize: 0.062,
    coat: "plain",
    mane: 0.2,
  },
  elk: {
    trunk: [
      [-0.8, 1.28, 0.05, 0.05, 0.05],
      [-0.74, 1.28, 0.17, 0.18, 0.18],
      [-0.52, 1.26, 0.26, 0.26, 0.28],
      [-0.2, 1.24, 0.27, 0.26, 0.32],
      [0.14, 1.24, 0.29, 0.34, 0.38],
      [0.42, 1.3, 0.27, 0.42, 0.42],
      [0.62, 1.28, 0.21, 0.3, 0.34],
      [0.78, 1.26, 0.08, 0.12, 0.14],
    ],
    hind: { hip: [0.16, 1.16, -0.5], hock: [0.62, -0.16], r: [0.18, 0.07, 0.046, 0.04] },
    fore: { hip: [0.15, 1.05, 0.46], hock: [0.58, 0.0], r: [0.13, 0.062, 0.042, 0.038] },
    neck: { from: [0, 1.4, 0.58], to: [0, 1.82, 0.98], r0: [0.17, 0.3], r1: [0.1, 0.17] },
    head: { length: 0.62, w: 0.11, h: 0.15, muzzle: 0.8, pitch: 0.55 },
    ears: [0.2, 0.06, 0.9],
    pattern: { back: 0.35, legs: 0.5, belly: 0.25, muzzle: -0.5 },
    tail: { from: [0, 1.38, -0.78], to: [0, 1.22, -0.9], r: [0.05, 0.04], hair: 0.2 },
    foot: "hoof",
    footSize: 0.055,
    coat: "fur",
    mane: 0.14,
  },
  wolf: {
    trunk: [
      [-0.55, 0.72, 0.03, 0.03, 0.03],
      [-0.5, 0.72, 0.11, 0.12, 0.12],
      [-0.34, 0.71, 0.155, 0.15, 0.17],
      [-0.08, 0.69, 0.145, 0.15, 0.15],
      [0.16, 0.68, 0.17, 0.18, 0.21],
      [0.36, 0.7, 0.175, 0.2, 0.22],
      [0.5, 0.73, 0.13, 0.15, 0.16],
      [0.57, 0.74, 0.04, 0.05, 0.05],
    ],
    hind: { hip: [0.11, 0.68, -0.36], hock: [0.31, -0.15], r: [0.105, 0.05, 0.03, 0.03] },
    fore: { hip: [0.11, 0.62, 0.32], hock: [0.32, 0.0], r: [0.08, 0.042, 0.03, 0.03] },
    neck: { from: [0, 0.78, 0.42], to: [0, 0.97, 0.66], r0: [0.15, 0.18], r1: [0.105, 0.13] },
    head: { length: 0.36, w: 0.1, h: 0.1, muzzle: 0.45, pitch: 0.18 },
    ears: [0.12, 0.045, 0.35],
    pattern: { back: 0.75, legs: -0.3, belly: 0.55, muzzle: 0.45 },
    tail: { from: [0, 0.76, -0.5], to: [0, 0.42, -0.86], r: [0.05, 0.085], hair: 0.9 },
    foot: "paw",
    footSize: 0.05,
    coat: "fur",
    mane: 0.09,
  },
  hound: {
    trunk: [
      [-0.5, 0.66, 0.03, 0.03, 0.03],
      [-0.45, 0.66, 0.09, 0.1, 0.1],
      [-0.3, 0.68, 0.12, 0.12, 0.13],
      [-0.06, 0.68, 0.1, 0.12, 0.1],
      [0.14, 0.64, 0.15, 0.17, 0.2],
      [0.34, 0.64, 0.17, 0.2, 0.23],
      [0.48, 0.67, 0.13, 0.15, 0.16],
      [0.55, 0.68, 0.04, 0.05, 0.05],
    ],
    hind: { hip: [0.1, 0.64, -0.33], hock: [0.29, -0.15], r: [0.09, 0.042, 0.026, 0.028] },
    fore: { hip: [0.12, 0.58, 0.31], hock: [0.3, 0.0], r: [0.085, 0.042, 0.028, 0.03] },
    neck: { from: [0, 0.7, 0.42], to: [0, 0.82, 0.62], r0: [0.13, 0.16], r1: [0.1, 0.12] },
    head: { length: 0.38, w: 0.12, h: 0.115, muzzle: 0.58, pitch: 0.12 },
    ears: [0.07, 0.04, 0.8],
    pattern: { back: 0.25, legs: 0.35, belly: 0.2, muzzle: -0.6, patches: 0.7 },
    tail: { from: [0, 0.7, -0.46], to: [0, 0.5, -0.8], r: [0.03, 0.012], hair: 0 },
    foot: "paw",
    footSize: 0.05,
    coat: "skin",
    mane: 0,
  },
  bear: {
    trunk: [
      [-0.95, 0.92, 0.05, 0.05, 0.05],
      [-0.88, 0.92, 0.26, 0.26, 0.28],
      [-0.6, 0.94, 0.4, 0.36, 0.42],
      [-0.2, 0.94, 0.42, 0.36, 0.44],
      [0.2, 0.98, 0.42, 0.4, 0.46],
      [0.5, 1.02, 0.4, 0.44, 0.46],
      [0.74, 1.02, 0.3, 0.32, 0.34],
      [0.88, 1.02, 0.08, 0.1, 0.1],
    ],
    hind: { hip: [0.26, 0.82, -0.58], hock: [0.38, -0.08], r: [0.24, 0.14, 0.11, 0.1] },
    fore: { hip: [0.28, 0.88, 0.5], hock: [0.44, 0.02], r: [0.21, 0.14, 0.115, 0.1] },
    neck: { from: [0, 1.08, 0.66], to: [0, 1.16, 1.0], r0: [0.29, 0.32], r1: [0.21, 0.23] },
    head: { length: 0.5, w: 0.205, h: 0.2, muzzle: 0.44, pitch: 0.24 },
    ears: [0.115, 0.075, 0.6],
    roundEars: true,
    pattern: { back: 0.25, legs: 0.6, belly: 0, muzzle: 0.4 },
    tail: { from: [0, 1.02, -0.92], to: [0, 0.9, -1.02], r: [0.07, 0.05], hair: 0.1 },
    foot: "paw",
    footSize: 0.13,
    coat: "fur",
    mane: 0.08,
  },
  // The aurochs: a hump over the shoulders and a low heavy head.
  tur: {
    trunk: [
      [-0.9, 1.14, 0.05, 0.05, 0.05],
      [-0.84, 1.14, 0.2, 0.2, 0.2],
      [-0.58, 1.1, 0.32, 0.3, 0.36],
      [-0.2, 1.08, 0.36, 0.33, 0.42],
      [0.16, 1.1, 0.37, 0.44, 0.46],
      [0.46, 1.14, 0.33, 0.52, 0.46],
      [0.7, 1.1, 0.25, 0.36, 0.36],
      [0.83, 1.06, 0.08, 0.1, 0.1],
    ],
    hind: { hip: [0.2, 0.98, -0.58], hock: [0.48, -0.12], r: [0.21, 0.09, 0.06, 0.054] },
    fore: { hip: [0.21, 0.9, 0.44], hock: [0.46, 0.0], r: [0.19, 0.09, 0.06, 0.054] },
    neck: { from: [0, 1.18, 0.6], to: [0, 1.06, 0.98], r0: [0.25, 0.37], r1: [0.17, 0.22] },
    head: { length: 0.58, w: 0.15, h: 0.175, muzzle: 0.62, pitch: 0.8 },
    ears: [0.15, 0.055, 1],
    pattern: { back: -0.25, legs: 0.7, belly: 0.2, muzzle: -0.5 },
    tail: { from: [0, 1.28, -0.86], to: [0, 0.5, -1.0], r: [0.028, 0.05], hair: 0.35 },
    foot: "hoof",
    footSize: 0.07,
    coat: "fur",
    mane: 0.15,
  },
  boar: {
    trunk: [
      [-0.68, 0.62, 0.04, 0.04, 0.04],
      [-0.62, 0.62, 0.16, 0.17, 0.17],
      [-0.4, 0.62, 0.22, 0.22, 0.24],
      [-0.08, 0.64, 0.24, 0.27, 0.27],
      [0.2, 0.67, 0.265, 0.39, 0.32],
      [0.42, 0.68, 0.25, 0.4, 0.31],
      [0.6, 0.65, 0.19, 0.27, 0.24],
      [0.7, 0.63, 0.06, 0.08, 0.08],
    ],
    hind: { hip: [0.14, 0.52, -0.44], hock: [0.25, -0.08], r: [0.14, 0.055, 0.036, 0.034] },
    fore: { hip: [0.14, 0.5, 0.36], hock: [0.25, 0.0], r: [0.12, 0.055, 0.038, 0.034] },
    neck: { from: [0, 0.7, 0.52], to: [0, 0.62, 0.78], r0: [0.21, 0.29], r1: [0.155, 0.19] },
    head: { length: 0.58, w: 0.145, h: 0.17, muzzle: 0.46, pitch: 0.42 },
    ears: [0.12, 0.06, 0.6],
    pattern: { back: 0.6, legs: 0.8, belly: 0.12, muzzle: -0.35 },
    tail: { from: [0, 0.72, -0.66], to: [0, 0.5, -0.76], r: [0.018, 0.02], hair: 0.3 },
    foot: "hoof",
    footSize: 0.045,
    coat: "fur",
    mane: 0.15,
  },
  lion: {
    trunk: [
      [-0.78, 0.92, 0.04, 0.04, 0.04],
      [-0.72, 0.92, 0.15, 0.16, 0.17],
      [-0.48, 0.92, 0.21, 0.2, 0.24],
      [-0.12, 0.9, 0.2, 0.2, 0.22],
      [0.2, 0.92, 0.24, 0.25, 0.3],
      [0.46, 0.96, 0.25, 0.28, 0.32],
      [0.66, 1.0, 0.18, 0.21, 0.22],
      [0.76, 1.02, 0.05, 0.06, 0.06],
    ],
    hind: { hip: [0.15, 0.86, -0.5], hock: [0.4, -0.18], r: [0.17, 0.075, 0.05, 0.05] },
    fore: { hip: [0.17, 0.84, 0.42], hock: [0.42, 0.0], r: [0.14, 0.075, 0.055, 0.052] },
    neck: { from: [0, 1.08, 0.56], to: [0, 1.46, 0.8], r0: [0.19, 0.25], r1: [0.12, 0.15] },
    head: { length: 0.42, w: 0.14, h: 0.15, muzzle: 0.45, pitch: 0.2 },
    ears: [0.09, 0.05, 0.7],
    roundEars: true,
    pattern: { back: 0.2, legs: 0, belly: 0.5, muzzle: 0.4 },
    tail: { from: [0, 1.0, -0.72], to: [0, 0.62, -1.34], r: [0.035, 0.03], hair: 0.15 },
    foot: "paw",
    footSize: 0.085,
    coat: "fur",
    mane: 0.12,
  },
  wyrm: {
    trunk: [
      [-1.25, 1.2, 0.06, 0.06, 0.06],
      [-1.15, 1.2, 0.22, 0.22, 0.22],
      [-0.8, 1.2, 0.36, 0.34, 0.36],
      [-0.3, 1.2, 0.42, 0.36, 0.44],
      [0.25, 1.26, 0.48, 0.42, 0.52],
      [0.65, 1.34, 0.44, 0.42, 0.48],
      [0.95, 1.42, 0.32, 0.32, 0.34],
      [1.12, 1.46, 0.14, 0.15, 0.15],
    ],
    hind: { hip: [0.3, 1.1, -0.8], hock: [0.5, -0.24], r: [0.28, 0.12, 0.09, 0.08] },
    fore: { hip: [0.32, 1.1, 0.62], hock: [0.54, 0.02], r: [0.24, 0.11, 0.085, 0.08] },
    neck: { from: [0, 1.56, 0.92], to: [0, 2.5, 1.95], r0: [0.23, 0.26], r1: [0.125, 0.14] },
    head: { length: 0.78, w: 0.17, h: 0.16, muzzle: 0.55, pitch: 0.1 },
    ears: [0.0, 0.0, 0],
    pattern: { back: 0.7, legs: 0.3, belly: 0.75, muzzle: 0.12 },
    tail: { from: [0, 1.22, -1.15], to: [0, 0.5, -3.3], r: [0.2, 0.03], hair: 0 },
    foot: "paw",
    footSize: 0.14,
    coat: "scales",
    mane: 0,
  },
  rat: {
    trunk: [
      [-0.42, 0.26, 0.03, 0.03, 0.03],
      [-0.37, 0.27, 0.11, 0.12, 0.12],
      [-0.2, 0.29, 0.155, 0.16, 0.16],
      [0.02, 0.28, 0.145, 0.15, 0.15],
      [0.2, 0.27, 0.115, 0.12, 0.13],
      [0.32, 0.27, 0.05, 0.06, 0.06],
    ],
    hind: { hip: [0.1, 0.26, -0.22], hock: [0.1, -0.08], r: [0.085, 0.035, 0.024, 0.024] },
    fore: { hip: [0.08, 0.22, 0.17], hock: [0.1, 0.0], r: [0.05, 0.026, 0.02, 0.02] },
    neck: { from: [0, 0.29, 0.24], to: [0, 0.31, 0.36], r0: [0.095, 0.105], r1: [0.075, 0.08] },
    head: { length: 0.25, w: 0.075, h: 0.075, muzzle: 0.32, pitch: 0.15 },
    ears: [0.085, 0.055, 0.8],
    roundEars: true,
    pattern: { back: 0.45, legs: 0, belly: 0.4, muzzle: 0.1 },
    tail: { from: [0, 0.26, -0.4], to: [0, 0.08, -1.0], r: [0.025, 0.006], hair: 0 },
    foot: "paw",
    footSize: 0.032,
    coat: "fur",
    mane: 0.05,
  },
};

export interface BeastFrame {
  build: BeastBuild;
  a: Anatomy;
  /** Overall scale and leg stretch. */
  s: number;
  lift: number;
  /** Where a rider sits. */
  saddle: V3;
  headNames: string[];
  neckEnds: V3[];
  neckBase: V3;
  tail: V3[];
  wings: WingFrame | null;
  /** Ground to withers. */
  height: number;
  length: number;
  legs: Array<{
    id: "FL" | "FR" | "BL" | "BR";
    hip: V3;
    hock: V3;
    foot: V3;
    r: readonly [number, number, number, number];
    front: boolean;
  }>;
}

export function beastFrame(build: BeastBuild): BeastFrame {
  const a = anatomy[build.species];
  const s = build.size;
  // Longer legs raise the whole trunk.
  const lift = (Math.min(a.hind.hip[1], a.fore.hip[1]) - 0.05) * (build.legs - 1) * s;
  const up = (p: V3): V3 => [p[0] * s * build.bulk ** 0.5, p[1] * s + lift, p[2] * s];
  const legs = (["FL", "FR", "BL", "BR"] as const).map((id) => {
    const front = id[0] === "F";
    const x = id[1] === "L" ? 1 : -1;
    const part = front ? a.fore : a.hind;
    const hip = up([part.hip[0] * x, part.hip[1], part.hip[2]]);
    const hockY = part.hock[0] * s * build.legs;
    const hock: V3 = [hip[0] * 1.02, hockY, hip[2] + part.hock[1] * s];
    const foot: V3 = [hip[0] * 1.02, a.footSize * s * 0.9, hip[2] + (front ? 0 : -0.03) * s];
    return { id, hip, hock, foot, r: part.r, front };
  });
  const base = up(a.neck.from);
  const end = up(a.neck.to);
  const reach = build.neck;
  const neckEnd: V3 = mix3(base, end, reach);
  const spread = build.heads === 1 ? [0] : build.heads === 2 ? [-1, 1] : [0, -1, 1];
  const neckEnds = spread.map((x): V3 => {
    const l = Math.hypot(neckEnd[1] - base[1], neckEnd[2] - base[2]);
    return [neckEnd[0] + x * l * 0.62, neckEnd[1] - Math.abs(x) * l * 0.16, neckEnd[2] - Math.abs(x) * l * 0.1];
  });
  const t0 = up(a.tail.from);
  const t1 = up(a.tail.to);
  const tailEnd = mix3(t0, t1, Math.max(build.tail, 0.05));
  const sag = build.species === "wyrm" ? -0.25 * s : 0.06 * s;
  const tail = [0, 0.33, 0.66, 1].map((k): V3 => {
    const p = mix3(t0, tailEnd, k);
    return [p[0], Math.max(p[1] + Math.sin(k * Math.PI) * sag, 0.05 * s), p[2]];
  });
  const withers = a.trunk[Math.floor(a.trunk.length * 0.62)] as Slice;
  const seat = a.trunk[Math.floor(a.trunk.length / 2)] as Slice;
  const height = (withers[1] + withers[3]) * s + lift;
  const first = a.trunk[0] as Slice;
  const last = a.trunk[a.trunk.length - 1] as Slice;
  const span = build.wingSpan * (build.species === "wyrm" ? 3.6 : 2.3) * s;
  return {
    build,
    a,
    s,
    lift,
    saddle: [0, (seat[1] + seat[3]) * s + lift, (seat[0] + 0.02) * s],
    headNames: spread.map((_, i) => (i === 0 ? "bhead" : `bhead${i + 1}`)),
    neckEnds,
    neckBase: base,
    tail,
    wings:
      build.wings === "none"
        ? null
        : {
            prefix: "",
            parent: "bchest",
            root: [
              withers[2] * s * build.bulk ** 0.5 * 0.7,
              (withers[1] + withers[3] * 0.72) * s + lift,
              (withers[0] + 0.02) * s,
            ],
            length: span,
            chord: span * (build.wings === "membrane" ? 0.5 : 0.36),
          },
    height,
    length: (last[0] - first[0]) * s,
    legs,
  };
}

export function beastRig(rig: Rig, f: BeastFrame): void {
  const { a, s, lift } = f;
  const mid = a.trunk[Math.floor(a.trunk.length / 2)] as Slice;
  const y = mid[1] * s + lift;
  rig.add("root", null, [0, y, a.hind.hip[2] * s * 0.6]);
  rig.add("bchest", "root", [0, y, a.fore.hip[2] * s * 0.45]);
  f.neckEnds.forEach((end, i) => {
    const tag = i === 0 ? "" : `${i + 1}`;
    rig.add(`neck${tag}`, "bchest", f.neckBase);
    rig.add(`nape${tag}`, `neck${tag}`, mix3(f.neckBase, end, 0.52));
    rig.add(`bhead${tag}`, `nape${tag}`, end);
    const { length, pitch, h } = a.head;
    const l = length * s * f.build.head;
    rig.add(`jaw${tag}`, `bhead${tag}`, [
      end[0],
      end[1] - Math.sin(pitch) * l * 0.18 - h * 0.35 * s * f.build.head,
      end[2] + Math.cos(pitch) * l * 0.18,
    ]);
  });
  rig.add("tail", "root", f.tail[0] as V3);
  rig.add("tail2", "tail", f.tail[1] as V3);
  rig.add("tail3", "tail2", f.tail[2] as V3);
  for (const leg of f.legs) {
    rig.add(`hip${leg.id}`, leg.front ? "bchest" : "root", leg.hip);
    rig.add(`hock${leg.id}`, `hip${leg.id}`, leg.hock);
    rig.add(`paw${leg.id}`, `hock${leg.id}`, leg.foot);
  }
  if (f.wings) wingRig(rig, f.wings);
}

/** The animal's colouring: dark along the back and legs, pale below, by its species. */
function coatTint(f: BeastFrame): Tint {
  const { pattern, trunk } = f.a;
  const { s } = f;
  const hock = Math.max(f.a.hind.hock[0], f.a.fore.hock[0]) * s * f.build.legs;
  const face = f.neckEnds[0] as V3;
  const muzzleZ = face[2] + f.a.head.length * s * f.build.head * 0.45;
  const under = ((trunk[Math.floor(trunk.length / 2)] as Slice)[1] - 0.05) * s + f.lift;
  const ramp = (x: number, from: number, to: number) => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  // A positive share is pale, a negative one dark (or the other way round for legs and backs).
  return (p, n, slot) => {
    if (slot !== "hide") return null;
    if (p[1] < hock * 1.15 && p[2] < face[2]) {
      const t = 1 - ramp(p[1], hock * 0.75, hock * 1.15);
      if (t > 0.02) return pattern.legs >= 0 ? ["hair", pattern.legs * t] : ["bone", -pattern.legs * t];
    }
    if (p[2] > muzzleZ) {
      const t = ramp(p[2], muzzleZ, muzzleZ + 0.12 * s);
      if (t > 0.3) return pattern.muzzle >= 0 ? ["bone", pattern.muzzle * t] : ["hair", -pattern.muzzle * t];
    }
    if (n[1] < -0.1 && (p[1] < under || p[2] > face[2] * 0.7)) return ["bone", pattern.belly * ramp(-n[1], 0.1, 0.8)];
    let dark = pattern.back * ramp(n[1], 0.15, 0.95);
    if (pattern.patches) {
      const spot = Math.sin((p[2] * 7.3) / s) + Math.sin((p[1] * 9.1 + p[0] * 6.7) / s + 1.3) * 0.9;
      dark = Math.max(dark, pattern.patches * ramp(spot, 0.7, 1.2));
    }
    return ["hair", dark];
  };
}

export function buildBeast(b: MeshBuilder, rig: Rig, f: BeastFrame): void {
  b.tinted(coatTint(f), () => beastParts(b, rig, f));
}

function beastParts(b: MeshBuilder, rig: Rig, f: BeastFrame): void {
  const { a, s, build, lift } = f;
  const j = (name: string) => rig.index(name);
  const fat = build.bulk;
  const girth = Math.sqrt(fat);
  const coat: LoftOptions = { slot: "hide", tile: a.coat, density: (a.coat === "scales" ? 2.2 : 3) / s };
  const rootZ = a.hind.hip[2] * s * 0.6;
  const chestZ = a.fore.hip[2] * s * 0.45;
  const spine = (z: number): Skin => {
    const t = (z - rootZ) / (chestZ - rootZ);
    return t <= 0 ? [j("root")] : t >= 1 ? [j("bchest")] : [j("root"), j("bchest"), t];
  };
  const trunkRing = (slice: Slice, puff = 0): Ring => {
    const [z, y, w, top, low] = slice;
    const h = top * s * lerp(1, girth, 0.5) + puff;
    const l = low * s * fat ** 0.7 + puff;
    return {
      c: [0, y * s + lift, z * s],
      u: [w * s * girth + puff, 0, 0],
      v: [0, h, 0],
      back: l / Math.max(h, 1e-5),
      skin: spine(z * s),
    };
  };
  b.part("trunk", () =>
    b.loft(
      a.trunk.map((x) => trunkRing(x)),
      { ...coat, seg: 16 },
    ),
  );

  b.part("legs", () => {
    for (const leg of f.legs) {
      const [r0, r1, r2, r3] = leg.r.map((r) => r * s * girth) as [number, number, number, number];
      const hip: Skin = [j(leg.front ? "bchest" : "root"), j(`hip${leg.id}`), 0.55];
      const upper: Skin = [j(`hip${leg.id}`)];
      const bend: Skin = [j(`hip${leg.id}`), j(`hock${leg.id}`), 0.55];
      const lower: Skin = [j(`hock${leg.id}`)];
      const foot: Skin = [j(`paw${leg.id}`)];
      b.tube(
        [
          { p: [leg.hip[0] * 0.5, leg.hip[1] + r0 * 1.15, leg.hip[2]], r: [r0 * 0.35, r0 * 0.6], skin: hip },
          { p: [leg.hip[0] * 0.84, leg.hip[1] + r0 * 0.35, leg.hip[2]], r: [r0 * 0.68, r0 * 1.08], skin: hip },
          { p: mix3(leg.hip, leg.hock, 0.2), r: [r0 * 0.74, r0 * 1.0], skin: upper },
          { p: mix3(leg.hip, leg.hock, 0.5), r: [r0 * 0.6, r0 * 0.74], skin: upper },
          { p: mix3(leg.hip, leg.hock, 0.82), r: [r1 * 1.05, r1 * 1.25], skin: upper },
          { p: leg.hock, r: [r1, r1 * 1.12], skin: bend },
          { p: mix3(leg.hock, leg.foot, 0.3), r: r2, skin: lower },
          { p: mix3(leg.hock, leg.foot, 0.85), r: r2 * 0.92, skin: lower },
          { p: leg.foot, r: r3, skin: foot },
        ],
        upper,
        { ...coat, seg: 9 },
      );
      const k = a.footSize * s * lerp(1, girth, 0.6);
      if (a.foot === "hoof") {
        b.at(place([leg.foot[0], 0, leg.foot[2]]), () =>
          b.column(
            [
              [0, k * 1.0, k * 1.15, k * 0.95],
              [k * 1.35, k * 0.8, k * 0.86, k * 0.82],
            ],
            foot,
            { slot: "dark", seg: 8, capStart: true, capEnd: true, density: 2 },
          ),
        );
      } else {
        b.ball([leg.foot[0], k * 0.62, leg.foot[2] + k * 0.45], [k * 0.95, k * 0.66, k * 1.3], foot, {
          ...coat,
          seg: 8,
        });
        b.detail(1, () => {
          for (const c of [-1, 0, 1]) {
            b.tube(
              [
                { p: [leg.foot[0] + c * k * 0.55, k * 0.55, leg.foot[2] + k * 1.35], r: k * 0.24 },
                { p: [leg.foot[0] + c * k * 0.62, k * 0.35, leg.foot[2] + k * 1.95], r: k * 0.15 },
                { p: [leg.foot[0] + c * k * 0.64, k * 0.02, leg.foot[2] + k * 2.25], r: k * 0.02 },
              ],
              foot,
              { slot: "bone", seg: 5, up: [0, 1, 0] },
            );
          }
        });
      }
    }
  });

  f.neckEnds.forEach((end, i) => {
    const tag = i === 0 ? "" : `${i + 1}`;
    neckAndHead(b, f, coat, end, tag, j);
  });

  b.part("tail", () => {
    if (build.tail <= 0.02) return;
    const names = ["tail", "tail", "tail2", "tail3"] as const;
    const hairy = a.tail.hair > 0.5;
    const [r0, r1] = [a.tail.r[0] * s * girth, a.tail.r[1] * s * girth];
    const nodes: Array<{ p: V3; r: number; skin: Skin }> = [];
    f.tail.forEach((p, k) => {
      const t = k / 3;
      const r = hairy ? [r0, r1 * 0.95, r1, r1 * 0.15][k] : lerp(r0, r1, t ** 0.8);
      nodes.push({ p, r: r as number, skin: k === 0 ? [j("root"), j("tail"), 0.5] : [j(names[k] as string)] });
      const next = f.tail[k + 1];
      if (next) {
        nodes.push({
          p: mix3(p, next, 0.5),
          r: hairy ? lerp(r0, r1, Math.min(1, t + 0.4)) * 1.05 : lerp(r0, r1, (t + 1 / 6) ** 0.8),
          skin: [j(names[k] as string), j(names[k + 1] as string), 0.5],
        });
      }
    });
    b.tube(nodes, [j("tail")], {
      ...(hairy
        ? { slot: build.species === "wolf" ? "hide" : "hair", tile: "hair", density: 4 / s }
        : build.species === "rat"
          ? { slot: "skin", tile: "scales", density: 9 / s }
          : coat),
      seg: 8,
      capEnd: true,
    });
    if (build.species === "wyrm") {
      const tip = f.tail[3] as V3;
      b.at(place(tip, [0, 0, 0], s), () =>
        b.plate(
          [
            [0, 0.05],
            [0.2, -0.02],
            [0.02, -0.02],
            [-0.02, -0.02],
            [-0.2, -0.02],
          ],
          0.05,
          [j("tail3")],
          { slot: "bone" },
        ),
      );
    }
    if (a.tail.hair > 0 && !hairy) {
      const tip = f.tail[3] as V3;
      b.ball(tip, [0.06 * s, 0.08 * s, 0.1 * s], [j("tail3")], { slot: "hair", tile: "hair", density: 4 / s });
    }
  });

  back(b, f, trunkRing, spine);
  if (f.wings) {
    const eagle: Plumage = { flight: "hair", covers: "cloth2", tile: "plume" };
    buildWings(b, rig, f.wings, build.wings === "feather" ? eagle : null);
  }
  if (build.tack !== "none") tack(b, f, trunkRing, j);
}

/** Shaggy fur: rows of locks round the neck, longest on top. */
function ruff(
  b: MeshBuilder,
  f: BeastFrame,
  nodes: ReadonlyArray<{ p: V3; r: readonly [number, number]; skin: Skin }>,
  end: V3,
): void {
  const { a, s, build } = f;
  const t = vec.norm(vec.sub(end, f.neckBase));
  const lift: V3 = [0, t[2], -t[1]];
  const boar = build.species === "boar";
  const around = b.lod === 0 ? 11 : 7;
  const rows = b.lod === 0 ? [1, 2, 3, 4, 5, 6] : [1, 3, 5];
  rows.forEach((row, k) => {
    const node = nodes[row] as (typeof nodes)[number];
    b.tufts(
      Array.from({ length: around }, (_, i) => {
        const w = ((i + (k % 2) * 0.5) / around) * Math.PI * 2;
        const top = Math.max(0, Math.cos(w));
        const out = vec.add([Math.sin(w), 0, 0], lift, Math.cos(w));
        const p = vec.add(vec.add(node.p, [Math.sin(w) * node.r[0] * 0.9, 0, 0]), lift, Math.cos(w) * node.r[1] * 0.9);
        const long =
          a.mane * s * (boar ? 0.5 + 1.1 * top ** 3 : 1.25 + 0.5 * top) * (0.85 + 0.3 * Math.sin(i * 5.1 + k * 2.3));
        const to = vec.add(vec.add(p, t, -long * (boar ? 0.55 : 1)), out, long * (boar ? 0.8 : 0.42));
        return { p, to, r: a.mane * s * (b.lod === 0 ? 0.5 : 0.75), skin: node.skin };
      }),
      [0],
      { slot: "hide", tile: "fur", density: 4 / s },
    );
  });
}

function neckAndHead(
  b: MeshBuilder,
  f: BeastFrame,
  coat: LoftOptions,
  end: V3,
  tag: string,
  j: (n: string) => number,
): void {
  const { a, s, build } = f;
  const girth = Math.sqrt(build.bulk);
  const base = f.neckBase;
  const arc = build.species === "wyrm" ? 0.3 * s : 0.03 * s;
  const eagle = build.headShape === "eagle";
  const cover: LoftOptions = eagle ? { slot: "cloth2", tile: "feathers", density: 3 / s } : coat;
  const nodes = [-0.12, 0, 0.2, 0.42, 0.62, 0.82, 1].map((t) => {
    const p = mix3(base, end, t);
    const bow = Math.sin(Math.max(0, t) * Math.PI) * arc;
    return {
      p: [p[0], p[1] + bow * 0.2, p[2] + bow] as V3,
      r: [
        lerp(a.neck.r0[0], a.neck.r1[0], Math.max(0, t)) * s * girth * (tag ? 0.86 : 1),
        lerp(a.neck.r0[1], a.neck.r1[1], Math.max(0, t) ** 0.8) * s * girth * (tag ? 0.86 : 1),
      ] as const,
      skin: (t <= 0
        ? [j("bchest"), j(`neck${tag}`), 0.5]
        : t < 0.42
          ? [j(`neck${tag}`)]
          : t < 0.6
            ? [j(`neck${tag}`), j(`nape${tag}`), 0.6]
            : t < 0.95
              ? [j(`nape${tag}`)]
              : [j(`nape${tag}`), j(`bhead${tag}`), 0.6]) as Skin,
    };
  });
  b.part(`neck${tag}`, () => {
    b.tube(nodes, [j(`neck${tag}`)], { ...cover, seg: 12, up: [0, 1, 0] });
    if (build.mane && a.mane > 0 && a.coat === "fur" && !eagle) {
      ruff(b, f, nodes, end);
    } else if (build.mane && a.mane > 0) {
      // A crest of hair along the top of the neck.
      const crest = [0, 0.2, 0.42, 0.62, 0.82, 1].map((t) => {
        const node = nodes[[0, 0.2, 0.42, 0.62, 0.82, 1].indexOf(t) + 1] as (typeof nodes)[number];
        const slope = Math.atan2(end[1] - base[1], end[2] - base[2]);
        const off = node.r[1] * 0.85;
        return {
          p: [node.p[0], node.p[1] + Math.cos(slope) * off, node.p[2] - Math.sin(slope) * off] as V3,
          r: [a.mane * s * 0.36, a.mane * s * (0.65 + 0.5 * Math.sin(t * Math.PI))] as const,
          skin: node.skin,
        };
      });
      b.tube(crest, [j(`neck${tag}`)], {
        slot: eagle ? "cloth2" : "hair",
        tile: eagle ? "feathers" : a.coat === "plain" ? "hair" : "fur",
        density: 4 / s,
        seg: 7,
        capStart: true,
        capEnd: true,
        up: [0, 1, 0],
      });
    }
  });
  const k = s * build.head * (tag ? 0.88 : 1);
  const head: Skin = [j(`bhead${tag}`)];
  const jaw: Skin = [j(`jaw${tag}`)];
  const { length, w, h, muzzle, pitch } = a.head;
  // Head frame: +Z along the muzzle, +Y up, in metres of the real animal.
  b.at(place(end, [pitch, 0, 0], k), () => {
    b.part(`beasthead${tag}.${build.headShape}`, () => {
      if (eagle) {
        eagleHead(b, head, jaw, w * 1.02, h * 1.1);
        return;
      }
      const slot: SlotId = build.headShape === "skull" ? "bone" : "hide";
      const o: LoftOptions = {
        ...coat,
        slot,
        density: (coat.density ?? 3) * s,
        ...(slot === "bone" ? { tile: "stone" as TileId } : {}),
      };
      const L = length;
      const oval = (z: number, y: number, rx: number, up: number, down: number, skin: Skin): Ring => ({
        c: [0, y, z],
        u: [rx, 0, 0],
        v: [0, up, 0],
        back: down / Math.max(up, 1e-5),
        e: 2.2,
        skin,
      });
      // Skull and upper muzzle.
      b.loft(
        [
          oval(-L * 0.26, 0.0, 0.01, 0.01, 0.01, head),
          oval(-L * 0.2, 0.01, w * 0.72, h * 0.7, h * 0.7, head),
          oval(-L * 0.02, 0.02, w * 1.02, h * 0.98, h * 0.86, head),
          oval(L * 0.18, 0.015, w * 0.98, h * 0.84, h * 0.66, head),
          oval(L * 0.34, 0, w * lerp(muzzle, 1, 0.45), h * 0.56, h * 0.42, head),
          oval(L * 0.56, -h * 0.08, w * muzzle, h * 0.46, h * 0.3, head),
          oval(L * 0.7, -h * 0.12, w * muzzle * 0.92, h * 0.42, h * 0.26, head),
          oval(L * 0.77, -h * 0.14, w * muzzle * 0.5, h * 0.24, h * 0.16, head),
          oval(L * 0.79, -h * 0.14, 0.004, 0.004, 0.004, head),
        ],
        { ...o, seg: 12 },
      );
      // Lower jaw on its own joint, so beasts can bite and roar.
      b.loft(
        [
          oval(-L * 0.02, -h * 0.5, w * 0.7, h * 0.3, h * 0.35, jaw),
          oval(L * 0.2, -h * 0.55, w * 0.76, h * 0.22, h * 0.34, jaw),
          oval(L * 0.45, -h * 0.52, w * muzzle * 0.82, h * 0.14, h * 0.22, jaw),
          oval(L * 0.68, -h * 0.48, w * muzzle * 0.7, h * 0.1, h * 0.16, jaw),
          oval(L * 0.74, -h * 0.46, 0.005, 0.005, 0.005, jaw),
        ],
        { ...o, seg: 9 },
      );
      for (const x of [-1, 1]) {
        const eyeZ = L * 0.2;
        const calm = build.species === "horse" || build.species === "elk";
        b.ball([x * w * 0.82, h * 0.38, eyeZ], [w * 0.14, h * 0.13, h * 0.15], head, { slot: "dark", seg: 7 });
        if (!calm) {
          b.ball([x * w * 0.88, h * 0.39, eyeZ + h * 0.04], [w * 0.1, h * 0.075, h * 0.09], head, {
            slot: "glow",
            seg: 6,
          });
        }
        b.detail(1, () =>
          b.tube(
            [
              { p: [x * w * 0.45, h * 0.66, eyeZ - L * 0.1], r: [w * 0.2, h * 0.12] },
              { p: [x * w * 0.82, h * 0.62, eyeZ + L * 0.02], r: [w * 0.2, h * 0.13] },
              { p: [x * w * 0.66, h * 0.36, eyeZ + L * 0.16], r: [w * 0.1, h * 0.06] },
            ],
            head,
            { ...o, seg: 6, up: [0, 1, 0] },
          ),
        );
        if (a.ears[0] > 0) {
          const [el, ew, spread] = a.ears;
          if (a.roundEars) {
            const at: V3 = [x * (w * 0.7 + el * spread * 0.4), h * 0.78 + el * 0.35, -L * 0.1];
            const tilt: V3 = [-0.15, x * 0.35, -x * 0.35 * spread];
            b.at(place(at, tilt), () => {
              b.ball([0, 0, 0], [ew, el * 0.62, ew * 0.42], head, { ...o, seg: 7 });
              b.detail(1, () =>
                b.ball([0, 0, ew * 0.2], [ew * 0.7, el * 0.44, ew * 0.3], head, { slot: "skin", seg: 6 }),
              );
            });
            continue;
          }
          b.tube(
            [
              { p: [x * w * 0.62, h * 0.72, -L * 0.08], r: [ew, ew * 0.6] },
              { p: [x * (w * 0.68 + el * spread * 0.5), h * 0.8 + el * 0.55, -L * 0.12], r: [ew * 0.95, ew * 0.45] },
              { p: [x * (w * 0.72 + el * spread), h * 0.8 + el, -L * 0.14], r: 0.004 },
            ],
            head,
            { ...o, seg: 6 },
          );
        }
      }
      b.detail(1, () => {
        if (a.coat === "plain") return;
        b.ball([0, -h * 0.02, L * 0.76], [w * muzzle * 0.42, h * 0.17, h * 0.14], head, { slot: "dark", seg: 7 });
        const fang = (x: number, z: number, y: number, l: number, skin: Skin, up: number) =>
          b.tube(
            [
              { p: [x, y, z], r: l * 0.2 },
              { p: [x, y + up * l, z + l * 0.12], r: l * 0.02 },
            ],
            skin,
            { slot: "bone", seg: 4 },
          );
        const big = build.species === "wyrm" ? 0.1 : build.species === "bear" ? 0.075 : 0.055;
        for (const x of [-1, 1]) {
          fang(x * w * muzzle * 0.62, L * 0.64, -h * 0.3, big, head, -1);
          fang(x * w * muzzle * 0.58, L * 0.58, -h * 0.46, big * 0.9, jaw, 1);
          if (build.species === "wyrm" || build.species === "bear") {
            fang(x * w * muzzle * 0.74, L * 0.46, -h * 0.3, big * 0.7, head, -1);
            fang(x * w * muzzle * 0.78, L * 0.32, -h * 0.3, big * 0.6, head, -1);
          }
        }
      });
      if (build.species === "boar") {
        for (const x of [-1, 1]) {
          b.tube(
            [
              { p: [x * w * 0.5, -h * 0.45, L * 0.5], r: 0.022 },
              { p: [x * w * 0.92, -h * 0.2, L * 0.6], r: 0.02 },
              { p: [x * w * 0.98, h * 0.45, L * 0.56], r: 0.003 },
            ],
            jaw,
            { slot: "bone", seg: 6 },
          );
        }
      }
    });
    b.part(`beasthorns${tag}.${build.horns}`, () => hornSet(b, build.horns, head, w, h, length));
  });
}

function eagleHead(b: MeshBuilder, head: Skin, jaw: Skin, w: number, h: number): void {
  const feathers: LoftOptions = { slot: "cloth2", tile: "feathers", density: 4 };
  b.loft(
    [
      [-0.16, 0.0, 0.01, 0.01],
      [-0.12, 0.01, w * 0.8, h * 0.8],
      [0.0, 0.02, w, h],
      [0.1, 0.01, w * 0.82, h * 0.82],
      [0.17, 0.0, w * 0.5, h * 0.56],
    ].map(([z, y, rx, ry]) => ({
      c: [0, y as number, z as number] as V3,
      u: [rx as number, 0, 0] as V3,
      v: [0, ry as number, 0] as V3,
      skin: head,
    })),
    { ...feathers, seg: 11 },
  );
  // A hooked beak.
  b.tube(
    [
      { p: [0, 0.01, 0.14], r: [w * 0.46, h * 0.5] },
      { p: [0, 0.0, 0.26], r: [w * 0.33, h * 0.38] },
      { p: [0, -0.045, 0.36], r: [w * 0.17, h * 0.22] },
      { p: [0, -0.13, 0.385], r: 0.004 },
    ],
    head,
    { slot: "metal2", tile: "plain", seg: 8, up: [0, 1, 0] },
  );
  b.tube(
    [
      { p: [0, -h * 0.5, 0.1], r: [w * 0.36, h * 0.18] },
      { p: [0, -h * 0.5, 0.24], r: [w * 0.2, h * 0.1] },
      { p: [0, -h * 0.52, 0.31], r: 0.004 },
    ],
    jaw,
    { slot: "metal2", tile: "plain", seg: 7, up: [0, 1, 0] },
  );
  for (const x of [-1, 1]) {
    b.ball([x * w * 0.72, h * 0.3, 0.09], [0.022, 0.026, 0.028], head, { slot: "glow", seg: 7 });
    b.tube(
      [
        { p: [x * w * 0.85, h * 0.46, 0.0], r: [0.03, 0.016] },
        { p: [x * w * 0.8, h * 0.52, 0.12], r: [0.02, 0.012] },
        { p: [x * w * 0.4, h * 0.42, 0.18], r: 0.004 },
      ],
      head,
      { ...feathers, seg: 5, up: [0, 1, 0] },
    );
    b.tube(
      [
        { p: [x * w * 0.5, h * 0.75, -0.05], r: [0.035, 0.02] },
        { p: [x * w * 0.75, h * 1.3, -0.12], r: [0.03, 0.014] },
        { p: [x * w * 0.8, h * 1.75, -0.2], r: 0.003 },
      ],
      head,
      { ...feathers, seg: 6 },
    );
  }
}

function hornSet(b: MeshBuilder, horns: BeastBuild["horns"], skin: Skin, w: number, h: number, l: number): void {
  if (horns === "none") return;
  const o: LoftOptions = { slot: "bone", tile: "bark", density: 6, seg: 7 };
  for (const x of [-1, 1]) {
    if (horns === "short" || horns === "long" || horns === "crown") {
      const k = horns === "short" ? 0.55 : 1;
      b.tube(
        [
          { p: [x * w * 0.5, h * 0.72, -l * 0.08], r: 0.05 * k },
          { p: [x * w * 0.95, h * 1.25, -l * 0.3 * k], r: 0.04 * k },
          { p: [x * w * 1.25, h * 1.6, -l * 0.62 * k], r: 0.026 * k },
          { p: [x * w * 1.1, h * 2.2, -l * 0.95 * k], r: 0.003 },
        ],
        skin,
        o,
      );
    }
    if (horns === "crown") {
      for (const [y, z, len] of [
        [0.35, -0.12, 0.3],
        [-0.15, -0.05, 0.24],
      ] as const) {
        b.tube(
          [
            { p: [x * w * 0.9, h * y, l * z], r: 0.03 },
            { p: [x * w * 1.6, h * (y + 0.3), l * (z - len)], r: 0.018 },
            { p: [x * w * 1.9, h * (y + 0.7), l * (z - len * 1.7)], r: 0.003 },
          ],
          skin,
          o,
        );
      }
    }
    if (horns === "antlers") {
      const beam: V3[] = [
        [x * w * 0.5, h * 0.8, -l * 0.04],
        [x * 0.26, h + 0.14, -0.14],
        [x * 0.5, h + 0.34, -0.12],
        [x * 0.66, h + 0.62, 0.02],
      ];
      b.tube(
        beam.map((p, i) => ({ p, r: [0.036, 0.032, 0.026, 0.004][i] as number })),
        skin,
        o,
      );
      for (const [from, tip] of [
        [1, [x * 0.3, h + 0.3, 0.12]],
        [2, [x * 0.46, h + 0.62, -0.2]],
        [2, [x * 0.78, h + 0.36, 0.04]],
        [1, [x * 0.42, h + 0.12, -0.3]],
      ] as Array<[number, V3]>) {
        b.tube(
          [
            { p: beam[from] as V3, r: 0.024 },
            { p: tip, r: 0.003 },
          ],
          skin,
          { ...o, seg: 5 },
        );
      }
    }
  }
}

/** Whatever grows along the back: locks of fur, a crest, quills or crystals. */
function back(b: MeshBuilder, f: BeastFrame, ring: (x: Slice) => Ring, spine: (z: number) => Skin): void {
  const { build, a, s } = f;
  if (a.coat === "fur" && a.mane > 0 && build.mane) {
    b.part("backfur", () => {
      const boar = build.species === "boar";
      const steps = b.lod === 0 ? 15 : 9;
      const list = Array.from({ length: steps }, (_, i) => {
        const t = (i + 0.5) / steps;
        const from = a.trunk[1] as Slice;
        const to = a.trunk[a.trunk.length - 2] as Slice;
        const z = lerp(from[0], to[0], t);
        const at = Math.max(
          1,
          a.trunk.findIndex((x) => x[0] >= z),
        );
        const [lo, hi] = [a.trunk[at - 1] as Slice, a.trunk[at] as Slice];
        const m = (z - lo[0]) / Math.max(hi[0] - lo[0], 1e-4);
        const r = ring(lo.map((x, q) => lerp(x, hi[q] as number, m)) as unknown as Slice);
        return (b.lod === 0 ? [-0.55, -0.2, 0.2, 0.55] : [-0.35, 0.35]).map((x) => {
          const w = x * 0.9 + 0.12 * Math.sin(i * 4.7 + x * 9);
          const p: V3 = [r.u[0] * Math.sin(w), r.c[1] + r.v[1] * Math.cos(w) * 0.95, z * s];
          const long = a.mane * s * (boar ? 0.7 + 1.2 * t : 0.7) * (1 - Math.abs(x) * 0.6);
          return {
            p,
            to: [p[0] * 1.08, p[1] + long * (boar ? 0.95 : 0.4), p[2] - long * (boar ? 0.75 : 1.1)] as V3,
            r: a.mane * s * 0.42,
            skin: spine(z * s),
          };
        });
      }).flat();
      b.tufts(list, [0], { slot: "hide", tile: "fur", density: 4 / s });
    });
  }
  if (build.spikes === "none") return;
  b.part(`spikes.${build.spikes}`, () => {
    const count = b.lod === 0 ? 11 : b.lod === 1 ? 8 : 5;
    const first = a.trunk[1] as Slice;
    const last = a.trunk[a.trunk.length - 2] as Slice;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const z = lerp(first[0], last[0], t);
      const k = a.trunk.findIndex((x) => x[0] >= z);
      const hi = a.trunk[Math.max(k, 1)] as Slice;
      const lo = a.trunk[Math.max(k, 1) - 1] as Slice;
      const m = (z - lo[0]) / Math.max(hi[0] - lo[0], 1e-4);
      const slice = lo.map((x, q) => lerp(x, hi[q] as number, m)) as unknown as Slice;
      const r = ring(slice);
      const top = r.c[1] + r.v[1];
      const grow = 0.55 + 0.75 * Math.sin(t * Math.PI);
      const skin = spine(z * s);
      if (build.spikes === "ridge") {
        b.at(place([0, top - 0.02 * s, z * s], [0, Math.PI / 2, 0], s * grow), () =>
          b.plate(
            [
              [-0.12, 0],
              [0.12, 0],
              [0.16, 0.24],
            ],
            0.05,
            skin,
            { slot: "bone", tile: "bark", density: 4, edge: 0.4 },
          ),
        );
      } else {
        const rows = build.spikes === "quills" ? [-0.5, 0, 0.5] : [i % 2 ? 0.45 : -0.35];
        for (const x of rows) {
          const root: V3 = [r.u[0] * x, top - Math.abs(x) * r.v[1] * 0.3, z * s];
          const l = (build.spikes === "quills" ? 0.17 : 0.34) * grow * s;
          b.tube(
            [
              { p: [root[0], root[1] - 0.05 * s, root[2]], r: (build.spikes === "quills" ? 0.016 : 0.075) * grow * s },
              {
                p: [root[0] + x * l * 0.4, root[1] + l * 0.55, root[2] - l * 0.25],
                r: (build.spikes === "quills" ? 0.013 : 0.07) * grow * s,
              },
              { p: [root[0] + x * l * 0.7, root[1] + l, root[2] - l * 0.6], r: 0.003 * s },
            ],
            skin,
            build.spikes === "quills" ? { slot: "hair", tile: "hair", density: 6, seg: 5 } : { slot: "glow", seg: 5 },
          );
        }
      }
    }
  });
}

function tack(b: MeshBuilder, f: BeastFrame, ring: (x: Slice, puff?: number) => Ring, j: (n: string) => number): void {
  const { a, s, build } = f;
  const seat = f.saddle;
  const skin: Skin = [j("root"), j("bchest"), 0.6];
  if (build.tack === "ram") {
    b.part("tack.ram", () => ram(b, f, ring, skin));
    return;
  }
  if (build.tack === "gun" || build.tack === "mortar" || build.tack === "bolts") {
    const kind = build.tack;
    b.part(`tack.${kind}`, () => gun(b, f, ring, skin, kind));
    return;
  }
  b.part(`tack.${build.tack}`, () => {
    // Saddle and girth.
    b.loft(
      [
        [-0.28, 0.12, 0.2],
        [-0.22, 0.09, 0.22],
        [-0.06, 0.03, 0.2],
        [0.12, 0.03, 0.18],
        [0.22, 0.12, 0.13],
        [0.26, 0.13, 0.05],
      ].map(([z, y, w]) => ({
        c: [0, seat[1] + ((y as number) - 0.02) * s, seat[2] + (z as number) * s] as V3,
        u: [(w as number) * s, 0, 0] as V3,
        v: [0, 0.045 * s, 0] as V3,
        back: 2.4,
        skin,
      })),
      { slot: "leather", tile: "leather", density: 6 / s, seg: 10, capStart: true, capEnd: true, keepRings: true },
    );
    const mid = a.trunk
      .map((x) => ring(x, 0.012 * s))
      .filter((r) => r.c[2] > seat[2] - 0.05 * s && r.c[2] < seat[2] + 0.4 * s);
    const g = mid[0];
    if (g) {
      b.loft(
        [-0.05, 0.05].map((z) => ({ ...g, c: [g.c[0], g.c[1], g.c[2] + z * s] as V3 })),
        { slot: "leather", tile: "leather", density: 6 / s, seg: 14 },
      );
    }
    if (build.tack === "saddle") {
      // A folded blanket under the saddle.
      const rows = a.trunk.map((x) => ring(x, 0.018 * s)).filter((r) => Math.abs(r.c[2] - seat[2]) < 0.42 * s);
      b.loft(rows, { slot: "trim", tile: "embroidery", density: 3 / s, seg: 9, arc: [0.27, 0.73] });
    } else {
      const cloth = build.tack === "caparison";
      const rows = a.trunk.map((x) => ring(x, 0.03 * s)).slice(1);
      const o: LoftOptions = cloth
        ? { slot: "cloth", tile: "embroidery", density: 1.8 / s }
        : { slot: "metal", tile: "lamellar", density: 3 / s };
      b.loft(rows, { ...o, seg: 14, arc: cloth ? [0.16, 0.84] : [0.14, 0.86] });
      if (cloth) {
        // The skirt of the caparison hangs to the knees.
        for (const x of [-1, 1]) {
          b.sheet(
            [0, 1, 2, 3].map((i) => {
              const t = i / 3;
              return {
                points: rows.map((r) => {
                  const y0 = r.c[1] - r.v[1] * 0.25;
                  const w = r.u[0] * lerp(1.0, 1.12, t) + 0.01 * s;
                  return [x * w, lerp(y0, f.legs[0] ? f.legs[0].hock[1] * 0.95 : 0.5, t), r.c[2]] as V3;
                }),
                skin: rows.map((r): Skin => {
                  const front = r.c[2] > (a.hind.hip[2] + a.fore.hip[2]) * 0.5 * s;
                  const side = x > 0 ? "L" : "R";
                  return [j(front ? "bchest" : "root"), j(`hip${front ? "F" : "B"}${side}`), t * 0.35];
                }),
              };
            }),
            o,
          );
        }
      }
      // Neck armour and a face plate.
      b.tube(
        [0.05, 0.35, 0.65, 0.92].map((t) => {
          const p = mix3(f.neckBase, f.neckEnds[0] as V3, t);
          return {
            p,
            r: [
              lerp(a.neck.r0[0], a.neck.r1[0], t) * s * 1.18,
              lerp(a.neck.r0[1], a.neck.r1[1], t) * s * 1.12,
            ] as const,
            skin: (t < 0.5 ? [j("neck")] : [j("nape")]) as Skin,
          };
        }),
        [j("neck")],
        { ...o, seg: 11, up: [0, 1, 0] },
      );
      b.at(place(f.neckEnds[0] as V3, [a.head.pitch, 0, 0], s * build.head), () => {
        const { length, w, h } = a.head;
        b.sheet(
          [-0.12, 0.12, 0.35, 0.58].map((z, i) => ({
            points: [-1, -0.5, 0, 0.5, 1].map(
              (x) => [x * w * (1.02 - i * 0.13), h * (1.12 - i * 0.2 - 0.55 * x * x), length * z] as V3,
            ),
            skin: [j("bhead")] as Skin,
          })),
          { slot: "metal", tile: "steel", density: 5 },
        );
        b.tube(
          [
            { p: [0, h * 0.95, length * 0.14], r: 0.028 },
            { p: [0, h * 1.75, length * 0.3], r: 0.002 },
          ],
          [j("bhead")],
          { slot: "metal2", seg: 5 },
        );
      });
    }
    b.detail(1, () => {
      // Bridle and stirrups.
      b.at(place(f.neckEnds[0] as V3, [a.head.pitch, 0, 0], s * build.head), () => {
        const { length, w, h, muzzle } = a.head;
        for (const [z, rx, ry] of [
          [0.08, w * 1.04, h * 0.98],
          [0.5, w * lerp(muzzle, 1, 0.12) * 1.1, h * 0.56],
        ] as const) {
          b.loft(
            [-0.012, 0.012].map((d) => ({
              c: [0, z > 0.3 ? -h * 0.05 : 0.01, length * z + d] as V3,
              u: [rx, 0, 0] as V3,
              v: [0, ry, 0] as V3,
              skin: [j("bhead")] as Skin,
            })),
            { slot: "leather", seg: 10 },
          );
        }
      });
      for (const x of [-1, 1]) {
        b.tube(
          [
            { p: [x * 0.24 * s, seat[1] - 0.05 * s, seat[2] + 0.06 * s], r: 0.012 * s },
            { p: [x * 0.36 * s, seat[1] - 0.62 * s, seat[2] + 0.1 * s], r: 0.012 * s },
          ],
          skin,
          { slot: "leather", seg: 4 },
        );
      }
    });
  });
}

/** A log with an iron beak, tied to two trestles on the back: it strikes the gate before the beast does. */
function ram(b: MeshBuilder, f: BeastFrame, ring: (x: Slice, puff?: number) => Ring, skin: Skin): void {
  const { a, s, build } = f;
  const top = Math.max(...a.trunk.map((x) => x[1] + x[3])) * s + f.lift + 0.24 * s;
  const nose = (f.neckEnds[0] as V3)[2] + (a.head.length * build.head + 0.42) * s;
  const tail = (a.trunk[0] as Slice)[0] * s - 0.1 * s;
  const wood: LoftOptions = { slot: "wood", tile: "bark", density: 2.2 / s, seg: 9 };
  b.tube(
    [
      { p: [0, top, tail], r: 0.15 * s },
      { p: [0, top, (tail + nose) / 2], r: 0.17 * s },
      { p: [0, top, nose - 0.2 * s], r: 0.18 * s },
    ],
    skin,
    { ...wood, up: [0, 1, 0], capStart: true, capEnd: true },
  );
  const iron: LoftOptions = { slot: "metal", tile: "steel", density: 3 / s, seg: 9, up: [0, 1, 0] } as LoftOptions;
  b.tube(
    [
      { p: [0, top, nose - 0.42 * s], r: 0.205 * s },
      { p: [0, top, nose - 0.12 * s], r: 0.22 * s },
      { p: [0, top, nose + 0.08 * s], r: 0.15 * s },
      { p: [0, top, nose + 0.2 * s], r: 0.03 * s },
    ],
    skin,
    { ...iron, capStart: true, capEnd: true },
  );
  trestles(b, f, ring, skin, top);
  b.detail(1, () => {
    for (const t of [0.12, 0.42, 0.66]) {
      const z = lerp(tail, nose, t);
      b.tube(
        [-0.05, 0.05].map((d) => ({ p: [0, top, z + d * s] as V3, r: 0.185 * s })),
        skin,
        { slot: t === 0.42 ? "leather" : "metal2", seg: 9, up: [0, 1, 0] },
      );
    }
  });
}

/**
 * A gun that shoots from the back of its beast. `gun`: a long barrel along the spine; `mortar`: a short fat one that
 * looks at the sky; `bolts`: a box of troughs, all of which shoot at once.
 */
function gun(
  b: MeshBuilder,
  f: BeastFrame,
  ring: (x: Slice, puff?: number) => Ring,
  skin: Skin,
  kind: "gun" | "mortar" | "bolts",
): void {
  const { a, s } = f;
  const top = Math.max(...a.trunk.map((x) => x[1] + x[3])) * s + f.lift + 0.24 * s;
  const middle = ((a.hind.hip[2] + a.fore.hip[2]) / 2) * s;
  trestles(b, f, ring, skin, top);
  // A bed of planks between the trestles.
  b.tube(
    [
      { p: [0, top, middle - 0.55 * s], r: [0.26 * s, 0.07 * s] },
      { p: [0, top, middle + 0.55 * s], r: [0.26 * s, 0.07 * s] },
    ],
    skin,
    { slot: "wood", tile: "bark", density: 2.2 / s, seg: 6, up: [0, 1, 0], capStart: true, capEnd: true },
  );
  const iron: LoftOptions = { slot: "metal", tile: "steel", density: 3 / s, seg: 10, capStart: true, capEnd: true };
  /** A barrel from its thick end, with a ring at the mouth and darkness inside. */
  const barrel = (from: V3, to: V3, thick: number, mouth: number) => {
    b.tube(
      [
        { p: mix3(from, to, -0.06), r: thick * 0.5 },
        { p: from, r: thick },
        { p: mix3(from, to, 0.55), r: lerp(thick, mouth, 0.7) },
        { p: mix3(from, to, 0.93), r: mouth },
        { p: to, r: mouth * 1.25 },
      ],
      skin,
      { ...iron, up: [0, 1, 0] },
    );
    b.tube(
      [
        { p: mix3(from, to, 0.99), r: mouth * 0.8 },
        { p: mix3(from, to, 1.012), r: mouth * 0.8 },
      ],
      skin,
      { slot: "dark", seg: 8, up: [0, 1, 0], capStart: true, capEnd: true },
    );
  };
  if (kind === "gun") {
    barrel([0, top + 0.2 * s, middle - 0.6 * s], [0, top + 0.34 * s, middle + 1.15 * s], 0.17 * s, 0.12 * s);
  } else if (kind === "mortar") {
    barrel([0, top + 0.12 * s, middle - 0.1 * s], [0, top + 0.72 * s, middle + 0.32 * s], 0.27 * s, 0.27 * s);
  } else {
    for (const [row, y] of [0.14, 0.32].entries())
      for (const x of [-0.21, 0, 0.21]) {
        const at = middle + row * 0.06 * s;
        barrel([x * s, top + y * s, at - 0.5 * s], [x * s, top + (y + 0.1) * s, at + 0.62 * s], 0.07 * s, 0.065 * s);
      }
  }
  b.detail(1, () => {
    for (const z of [middle - 0.32 * s, middle + 0.3 * s]) {
      b.tube(
        [-0.04, 0.04].map((d) => ({ p: [0, top + 0.02 * s, z + d * s] as V3, r: [0.3 * s, 0.12 * s] as const })),
        skin,
        { slot: "metal2", seg: 8, up: [0, 1, 0] },
      );
    }
  });
}

/** What a beast carries on its back stands on two trestles, held by straps. */
function trestles(
  b: MeshBuilder,
  f: BeastFrame,
  ring: (x: Slice, puff?: number) => Ring,
  skin: Skin,
  top: number,
): void {
  const { a, s, build } = f;
  const wide = build.bulk ** 0.5;
  const wood: LoftOptions = { slot: "wood", tile: "bark", density: 2.2 / s, seg: 9 };
  const rows = a.trunk.filter((x) => x[0] > a.hind.hip[2] * 0.9 && x[0] < a.fore.hip[2] * 1.2);
  const carriers = [rows[0], rows[rows.length - 1]].filter((x): x is Slice => x !== undefined);
  for (const slice of carriers) {
    const z = slice[0] * s;
    for (const x of [-1, 1]) {
      b.tube(
        [
          { p: [x * slice[2] * wide * s * 1.08, slice[1] * s + f.lift, z], r: 0.05 * s },
          { p: [x * 0.13 * s, top + 0.12 * s, z], r: 0.045 * s },
        ],
        skin,
        { ...wood, seg: 6, capEnd: true },
      );
    }
    b.tube(
      [-1, 1].map((x) => ({ p: [x * 0.24 * s, top - 0.16 * s, z] as V3, r: 0.045 * s })),
      skin,
      { ...wood, seg: 6, up: [0, 1, 0], capStart: true, capEnd: true },
    );
    const g = ring(slice, 0.025 * s);
    b.loft(
      [-0.06, 0.06].map((d) => ({ ...g, c: [g.c[0], g.c[1], g.c[2] + d * s] as V3 })),
      { slot: "leather", tile: "leather", density: 6 / s, seg: 14 },
    );
  }
}

export interface BirdFrame {
  build: BirdBuild;
  s: number;
  wings: WingFrame;
  height: number;
}

export function birdFrame(build: BirdBuild): BirdFrame {
  const s = build.span / 1.4;
  return {
    build,
    s,
    height: 0.4 * s,
    wings: {
      prefix: "",
      parent: "root",
      root: [0.05 * s, 0.28 * s, 0.04 * s],
      length: 0.66 * s,
      chord: (build.kind === "bat" ? 0.42 : 0.3) * s,
    },
  };
}

export function birdRig(rig: Rig, f: BirdFrame): void {
  rig.add("root", null, [0, 0.26 * f.s, 0]);
  rig.add("bhead", "root", [0, 0.31 * f.s, 0.17 * f.s]);
  rig.add("tail", "root", [0, 0.25 * f.s, -0.18 * f.s]);
  wingRig(rig, f.wings);
}

export function buildBird(b: MeshBuilder, rig: Rig, f: BirdFrame): void {
  const { s, build } = f;
  const j = (n: string) => rig.index(n);
  const crow = build.kind === "crow";
  const fat = Math.sqrt(build.bulk);
  const coat: LoftOptions = { slot: "hide", tile: crow ? "feathers" : "fur", density: 5 / s };
  b.part("bird", () => {
    b.loft(
      [
        [-0.26, 0.24, 0.01, 0.01],
        [-0.18, 0.25, 0.045, 0.04],
        [0, 0.26, 0.085, 0.088],
        [0.12, 0.285, 0.075, 0.078],
        [0.2, 0.31, 0.045, 0.05],
      ].map(([z, y, rx, ry], i) => ({
        c: [0, (y as number) * s, (z as number) * s] as V3,
        u: [(rx as number) * s * fat, 0, 0] as V3,
        v: [0, (ry as number) * s * fat, 0] as V3,
        skin: (i === 4 ? [j("root"), j("bhead"), 0.6] : [j("root")]) as Skin,
      })),
      { ...coat, seg: 9 },
    );
    b.ball([0, 0.325 * s, 0.235 * s], [0.052 * s, 0.054 * s, 0.064 * s], [j("bhead")], coat);
    for (const x of [-1, 1]) {
      b.ball([x * 0.034 * s, 0.34 * s, 0.275 * s], 0.013 * s, [j("bhead")], { slot: "glow", seg: 5 });
      if (!crow) {
        b.tube(
          [
            { p: [x * 0.03 * s, 0.36 * s, 0.22 * s], r: [0.024 * s, 0.012 * s] },
            { p: [x * 0.055 * s, 0.45 * s, 0.2 * s], r: 0.002 * s },
          ],
          [j("bhead")],
          { ...coat, seg: 5 },
        );
      }
      b.tube(
        [
          { p: [x * 0.035 * s, 0.2 * s, -0.04 * s], r: 0.012 * s },
          { p: [x * 0.04 * s, 0.11 * s, -0.07 * s], r: 0.008 * s },
          { p: [x * 0.045 * s, 0.07 * s, -0.01 * s], r: 0.002 * s },
        ],
        [j("root")],
        { slot: "dark", seg: 4 },
      );
    }
    if (crow) {
      b.tube(
        [
          { p: [0, 0.32 * s, 0.28 * s], r: [0.022 * s, 0.024 * s] },
          { p: [0, 0.312 * s, 0.35 * s], r: [0.012 * s, 0.014 * s] },
          { p: [0, 0.295 * s, 0.39 * s], r: 0.002 * s },
        ],
        [j("bhead")],
        { slot: "dark", seg: 6, up: [0, 1, 0] },
      );
    } else {
      b.ball([0, 0.305 * s, 0.29 * s], [0.026 * s, 0.022 * s, 0.026 * s], [j("bhead")], { slot: "dark", seg: 6 });
    }
    b.sheet(
      [0, 1, 2].map((i) => ({
        points: [-1, 0, 1].map(
          (x) => [x * (0.03 + i * 0.03) * s, 0.245 * s, (-0.17 - i * 0.1 - (x === 0 ? 0.03 : 0)) * s] as V3,
        ),
        skin: [j("tail")] as Skin,
      })),
      { slot: crow ? "hide" : "cloth", tile: crow ? "feathers" : "membrane", density: 5 / s },
    );
  });
  buildWings(b, rig, f.wings, crow ? { flight: "hair", covers: "hide", tile: "plume" } : null);
}
