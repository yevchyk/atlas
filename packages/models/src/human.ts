import type { HumanBuild, HumanPlace, humanParts } from "@atlas/shared";
import type { Matrix4 } from "three";
import { type LoftOptions, lerp, type MeshBuilder, mix3, place, type Skin, type Tint, type V3 } from "./mesh";
import type { Rig } from "./rig";
import { buildHollow, buildMoss, buildRootFeet, buildRoots, buildStump } from "./tree";

/** One concrete choice of parts: what a single fighter of the squad wears. */
export type HumanOutfit = { [P in HumanPlace]: (typeof humanParts)[P][number] };

/** Sizes of a body, worked out once from the build and shared by the mesh, the clothes and the animations. */
export interface HumanFrame {
  build: HumanBuild;
  /** Height against a 1.78 m adult: everything scales with it. */
  s: number;
  female: boolean;
  hipY: number;
  kneeY: number;
  ankleY: number;
  hipX: number;
  spineY: number;
  chestY: number;
  shoulderY: number;
  shoulderX: number;
  neckY: number;
  headY: number;
  headR: number;
  upperArm: number;
  foreArm: number;
  limb: number;
  origin: V3;
  prefix: string;
}

export function humanFrame(build: HumanBuild, origin: V3 = [0, 0, 0], prefix = ""): HumanFrame {
  const s = build.height / 1.78;
  const female = build.sex === "female";
  const legs = 0.92 * s * build.legs;
  const trunk = s * lerp(1.06, 1, build.legs);
  const hipY = legs;
  const wide = Math.sqrt(build.bulk);
  return {
    build,
    s,
    female,
    hipY,
    kneeY: legs * 0.53,
    ankleY: 0.085 * s,
    hipX: (female ? 0.096 : 0.093) * s * build.hips * lerp(1, wide, 0.7),
    spineY: hipY + 0.14 * trunk,
    chestY: hipY + 0.31 * trunk,
    shoulderY: hipY + 0.52 * trunk,
    shoulderX: (female ? 0.175 : 0.205) * s * build.shoulders * lerp(1, wide, 0.55),
    neckY: hipY + 0.565 * trunk,
    headY: hipY + 0.645 * trunk,
    headR: 0.128 * s * build.head,
    upperArm: 0.285 * s * build.arms,
    foreArm: 0.255 * s * build.arms,
    limb: (female ? 0.88 : 1) * s * wide,
    origin,
    prefix,
  };
}

export function humanRig(rig: Rig, f: HumanFrame, parent: string | null): void {
  const o = f.origin;
  const at = (x: number, y: number, z = 0): V3 => [o[0] + x, o[1] + y, o[2] + z];
  const n = (name: string) => f.prefix + name;
  rig.add(n("hips"), parent, at(0, f.hipY));
  rig.add(n("spine"), n("hips"), at(0, f.spineY));
  rig.add(n("chest"), n("spine"), at(0, f.chestY));
  rig.add(n("head"), n("chest"), at(0, f.neckY, 0));
  const out = 0.05 * f.s;
  for (const [side, x] of [
    ["R", -1],
    ["L", 1],
  ] as const) {
    rig.add(n(`arm${side}`), n("chest"), at(x * f.shoulderX, f.shoulderY));
    rig.add(n(`elbow${side}`), n(`arm${side}`), at(x * (f.shoulderX + out), f.shoulderY - f.upperArm));
    rig.add(
      n(`hand${side}`),
      n(`elbow${side}`),
      at(x * (f.shoulderX + out * 1.4), f.shoulderY - f.upperArm - f.foreArm),
    );
    rig.add(n(`leg${side}`), n("hips"), at(x * f.hipX, f.hipY - 0.02 * f.s));
    rig.add(n(`knee${side}`), n(`leg${side}`), at(x * f.hipX * 1.06, f.kneeY, 0.005 * f.s));
    rig.add(n(`foot${side}`), n(`knee${side}`), at(x * f.hipX * 1.1, f.ankleY));
  }
  rig.add(n("cloak"), n("chest"), at(0, f.shoulderY - 0.02 * f.s, -0.13 * f.s));
  rig.add(n("cloak2"), n("cloak"), at(0, f.hipY, -0.17 * f.s));
}

type J = (name: string) => number;
type Row = readonly [number, number, number, number?, number?, number?];

export function buildHuman(b: MeshBuilder, rig: Rig, f: HumanFrame, wear: HumanOutfit, seated: boolean): void {
  const j: J = (name) => rig.index(f.prefix + name);
  // Hems and boots are dusty from the road, so clothes do not look like one flat colour.
  const dust: Tint = (p, n, slot) => {
    const y = (p[1] - f.origin[1]) / f.s;
    if (slot === "cloth" || slot === "cloth2" || slot === "leather") {
      if (y < 0.62) return ["leather", 0.5 * (1 - Math.max(0, y) / 0.62) ** 1.3];
      return n[1] > 0.4 ? ["cloth2", 0.1 * n[1]] : ["dark", 0.16 * Math.max(0, -n[1])];
    }
    if (slot === "skin" && f.build.surface !== "skin") {
      if (f.build.surface === "fur") return ["hair", 0.6 * Math.max(0, 1 - y / 0.8)];
      return n[1] > 0.35 ? ["hair", 0.75 * Math.min(1, (n[1] - 0.35) * 2)] : null;
    }
    return null;
  };
  b.at(place(f.origin), () =>
    b.tinted(dust, () => {
      body(b, f, wear, j);
      head(b, f, wear, j);
      clothes(b, f, wear, j, seated);
      gear(b, f, wear, j);
    }),
  );
}

const surfaceTile = (f: HumanFrame) =>
  (({ skin: "skin", bark: "mossy-bark", stone: "stone", fur: "fur" }) as const)[f.build.surface];

/** Skinning of the trunk: hips, spine and chest blend into each other by height. */
function trunk(f: HumanFrame, j: J) {
  return (y: number): Skin => {
    if (y <= f.hipY) return [j("hips")];
    if (y < f.spineY) return [j("hips"), j("spine"), (y - f.hipY) / (f.spineY - f.hipY)];
    if (y < f.chestY) return [j("spine"), j("chest"), (y - f.spineY) / (f.chestY - f.spineY)];
    return [j("chest")];
  };
}

/** The outline of the trunk from the groin to the neck. `puff` widens it for clothes and armour. */
function trunkRows(f: HumanFrame, puff: number): Row[] {
  const { s, build } = f;
  const w = lerp(1, Math.sqrt(build.bulk), 0.8);
  const belly = Math.max(0, build.bulk - 1.05) * 0.16 * s;
  const p = puff * s;
  const sh = f.shoulderX;
  const hump = build.hunch * 0.12 * s;
  const y = (t: number) => lerp(f.hipY, f.neckY, t);
  if (f.female) {
    return [
      [y(-0.13), 0.085 * s * w + p, 0.07 * s * w + p, 0.08 * s * w + p],
      [y(0), 0.162 * s * build.hips * w + p, 0.098 * s * w + p, 0.118 * s * w + p],
      [y(0.13), 0.16 * s * build.hips * w + p, 0.102 * s * w + p + belly * 0.5, 0.108 * s * w + p],
      [y(0.32), 0.118 * s * build.waist * w + p, 0.086 * s * w + p + belly, 0.078 * s * w + p],
      [y(0.5), 0.132 * s * w + p, 0.098 * s * w + p + belly * 0.6, 0.086 * s * w + p + hump * 0.4],
      [y(0.64), 0.147 * s * w + p, 0.128 * s * w + p, 0.094 * s * w + p + hump * 0.8],
      [y(0.76), sh * 0.88 + p, 0.104 * s * w + p, 0.098 * s * w + p + hump],
      [y(0.9), sh * 0.82 + p * 0.8, 0.066 * s * w + p * 0.8, 0.08 * s * w + p * 0.8 + hump * 0.8],
      [y(1.0), 0.064 * s * w + p * 0.5, 0.052 * s + p * 0.5, 0.058 * s + p * 0.5],
    ];
  }
  return [
    [y(-0.13), 0.085 * s * w + p, 0.075 * s * w + p, 0.08 * s * w + p],
    [y(0), 0.153 * s * build.hips * w + p, 0.1 * s * w + p, 0.112 * s * w + p],
    [y(0.13), 0.152 * s * build.hips * w + p, 0.105 * s * w + p + belly * 0.7, 0.1 * s * w + p],
    [y(0.32), 0.148 * s * build.waist * w + p, 0.1 * s * w + p + belly, 0.088 * s * w + p],
    [y(0.5), 0.168 * s * w + p, 0.114 * s * w + p + belly * 0.7, 0.1 * s * w + p + hump * 0.4],
    [y(0.64), 0.186 * s * w * lerp(1, build.shoulders, 0.6) + p, 0.13 * s * w + p, 0.112 * s * w + p + hump * 0.8],
    [y(0.78), sh * 0.93 + p, 0.112 * s * w + p, 0.115 * s * w + p + hump],
    [y(0.91), sh * 0.86 + p * 0.8, 0.075 * s * w + p * 0.8, 0.095 * s * w + p * 0.8 + hump * 0.9],
    [y(1.0), 0.075 * s * w + p * 0.5, 0.06 * s * w + p * 0.5, 0.068 * s * w + p * 0.5],
  ];
}

function armPath(f: HumanFrame, j: J, side: "R" | "L", radii: readonly number[], to = 1) {
  const x = side === "R" ? -1 : 1;
  const out = 0.05 * f.s;
  const a: V3 = [x * (f.shoulderX - 0.012 * f.s), f.shoulderY + 0.012 * f.s, 0];
  const e: V3 = [x * (f.shoulderX + out), f.shoulderY - f.upperArm, 0];
  const h: V3 = [x * (f.shoulderX + out * 1.4), f.shoulderY - f.upperArm - f.foreArm, 0];
  const nodes: Array<{ p: V3; skin: Skin }> = [
    { p: [a[0] - x * 0.055 * f.s, a[1] + 0.006 * f.s, 0], skin: [j("chest"), j(`arm${side}`), 0.25] },
    { p: a, skin: [j(`arm${side}`)] },
    { p: mix3(a, e, 0.5), skin: [j(`arm${side}`)] },
    { p: mix3(a, e, 0.88), skin: [j(`arm${side}`), j(`elbow${side}`), 0.25] },
    { p: mix3(e, h, 0.1), skin: [j(`arm${side}`), j(`elbow${side}`), 0.75] },
    { p: mix3(e, h, 0.35), skin: [j(`elbow${side}`)] },
    { p: mix3(e, h, to), skin: [j(`elbow${side}`)] },
  ];
  return nodes.map((node, i) => ({ ...node, r: (radii[i] ?? 0.04) * f.limb * (i === 0 ? 0.8 : i === 1 ? 0.94 : 1) }));
}

function legPath(f: HumanFrame, j: J, side: "R" | "L", radii: readonly number[], to = 1) {
  const x = side === "R" ? -1 : 1;
  const a: V3 = [x * f.hipX, f.hipY - 0.01 * f.s, 0];
  const k: V3 = [x * f.hipX * 1.06, f.kneeY, 0.008 * f.s];
  const n: V3 = [x * f.hipX * 1.1, f.ankleY, -0.004 * f.s];
  const nodes: Array<{ p: V3; skin: Skin }> = [
    { p: [a[0], a[1] + 0.05 * f.s, 0], skin: [j("hips"), j(`leg${side}`), 0.4] },
    { p: mix3(a, k, 0.12), skin: [j("hips"), j(`leg${side}`), 0.8] },
    { p: mix3(a, k, 0.5), skin: [j(`leg${side}`)] },
    { p: mix3(a, k, 0.9), skin: [j(`leg${side}`), j(`knee${side}`), 0.3] },
    { p: mix3(k, n, 0.1), skin: [j(`leg${side}`), j(`knee${side}`), 0.8] },
    { p: mix3(k, n, 0.38), skin: [j(`knee${side}`)] },
    { p: mix3(k, n, to), skin: [j(`knee${side}`)] },
  ];
  return nodes.map((node, i) => ({ ...node, r: (radii[i] ?? 0.05) * f.limb }));
}

const sides = ["R", "L"] as const;

function body(b: MeshBuilder, f: HumanFrame, wear: HumanOutfit, j: J): void {
  const tile = surfaceTile(f);
  const rough = f.build.surface !== "skin";
  const density = tile === "skin" ? 2 : 1.6 / f.s;
  const own: LoftOptions = { slot: "skin", tile, density, seg: 12 };
  b.part("body", () => {
    if (wear.torso === "bare" || wear.torso === "rags" || rough) {
      b.column(trunkRows(f, 0), trunk(f, j), { ...own, seg: 14, capStart: true });
    }
    // Neck and hands are always there.
    const r = (f.female ? 0.048 : 0.062) * f.s * lerp(1, Math.sqrt(f.build.bulk), 0.7);
    b.column(
      [
        [f.shoulderY + 0.01 * f.s, r * 1.35, r * 1.1, r * 1.3],
        [f.neckY, r * 1.02, r, r * 1.05],
        [f.headY + 0.03 * f.s, r * 0.95, r * 0.95, r],
      ],
      (y) => [j("chest"), j("head"), y > f.neckY ? 1 : 0.3],
      { ...own, seg: 8 },
    );
    if (f.build.surface === "bark") {
      const arm = [0.062, 0.068, 0.056, 0.05, 0.05, 0.052, 0.04];
      const leg = [0.082, 0.09, 0.08, 0.07, 0.07, 0.078, 0.07];
      const limbs = sides.flatMap((side) => [armPath(f, j, side, arm).slice(1), legPath(f, j, side, leg)]);
      buildRoots(b, f, { rows: trunkRows(f, 0), skin: trunk(f, j) }, limbs);
    }
    const bareArms = wear.torso === "bare" || wear.torso === "rags";
    for (const side of sides) {
      const x = side === "R" ? -1 : 1;
      const radii = f.female
        ? [0.05, 0.052, 0.043, 0.036, 0.036, 0.037, 0.026]
        : [0.062, 0.068, 0.056, 0.044, 0.045, 0.048, 0.031];
      if (bareArms) b.tube(armPath(f, j, side, radii), [0], { ...own, seg: 8 });
      hand(b, f, j, side, x, own);
      if (wear.legs === "bare" || wear.legs === "loincloth" || wear.legs === "skirt") {
        const leg = f.female
          ? [0.08, 0.088, 0.07, 0.052, 0.051, 0.054, 0.034]
          : [0.082, 0.09, 0.075, 0.056, 0.055, 0.06, 0.038];
        b.tube(legPath(f, j, side, leg), [0], { ...own, seg: 9 });
      }
    }
  });
}

function hand(b: MeshBuilder, f: HumanFrame, j: J, side: "R" | "L", x: number, own: LoftOptions): void {
  const k = f.limb * f.build.hands;
  const wrist: V3 = [x * (f.shoulderX + 0.07 * f.s), f.shoulderY - f.upperArm - f.foreArm, 0];
  // A fist around whatever it holds: the grip runs along Z.
  b.tube(
    [
      { p: [wrist[0], wrist[1] + 0.012 * k, 0], r: [0.024 * k, 0.028 * k] },
      { p: [wrist[0], wrist[1] - 0.025 * k, 0], r: [0.031 * k, 0.042 * k] },
      { p: [wrist[0], wrist[1] - 0.065 * k, 0], r: [0.033 * k, 0.044 * k] },
      { p: [wrist[0], wrist[1] - 0.095 * k, 0], r: [0.02 * k, 0.03 * k] },
    ],
    [j(`hand${side}`)],
    { ...own, seg: 7, capEnd: true, capStart: false, e: 2.6 },
  );
  b.detail(0, () => {
    b.tube(
      [
        { p: [wrist[0] - x * 0.012 * k, wrist[1] - 0.02 * k, 0.03 * k], r: 0.014 * k },
        { p: [wrist[0] - x * 0.034 * k, wrist[1] - 0.05 * k, 0.034 * k], r: 0.013 * k },
        { p: [wrist[0] - x * 0.036 * k, wrist[1] - 0.075 * k, 0.012 * k], r: 0.009 * k },
      ],
      [j(`hand${side}`)],
      { ...own, seg: 5, capEnd: true },
    );
  });
}

/** Frame of the right or left hand: +Z runs along the grip, +Y points back up the forearm. */
export function grip(f: HumanFrame, side: "R" | "L"): Matrix4 {
  const x = side === "R" ? -1 : 1;
  const y = f.shoulderY - f.upperArm - f.foreArm - 0.045 * f.limb * f.build.hands;
  return place([x * (f.shoulderX + 0.07 * f.s), y, 0], [0, 0, 0], f.s);
}

function head(b: MeshBuilder, f: HumanFrame, wear: HumanOutfit, j: J): void {
  const h: Skin = [j("head")];
  const r = f.headR;
  const y = f.headY + 0.045 * f.s;
  const tile = surfaceTile(f);
  const jaw = f.female ? 0.86 : 1;
  const own: LoftOptions = { slot: "skin", tile, density: tile === "skin" ? 2 : 2 / f.s };
  // Chin → crown. Units of the head radius around the ear line.
  b.at(place([0, y, 0.012 * f.s], [f.build.hunch * 0.25, 0, 0], r), () => {
    b.part("head", () => {
      b.column(
        [
          [-0.86, 0.14, 0.62, 0.05, 0.02],
          [-0.8, 0.36 * jaw, 0.74, 0.22, 0.02],
          [-0.55, 0.56 * jaw, 0.78, 0.5, 0.02],
          [-0.22, 0.68, 0.79, 0.72, 0],
          [0.12, 0.74, 0.78, 0.86, -0.02],
          [0.42, 0.75, 0.8, 0.9, -0.03],
          [0.72, 0.62, 0.64, 0.76, -0.04],
          [0.94, 0.32, 0.32, 0.42, -0.05],
          [1.0, 0.02, 0.02, 0.02, -0.06],
        ],
        h,
        { ...own, seg: 14 },
      );
      if (f.build.surface === "fur") snout(b, h, own);
      else if (f.build.surface !== "bark") face(b, f, h, own);
      if (f.build.surface === "bark") buildHollow(b, h);
      else if (f.build.surface !== "skin") {
        // Eyes of trees and stones burn, and are seen from afar.
        for (const x of [-1, 1]) b.ball([x * 0.3, 0.1, 0.76], [0.13, 0.08, 0.08], h, { slot: "glow", seg: 6 });
      }
    });
    hairParts(b, wear, j, h);
    beardParts(b, wear, h);
    hatParts(b, wear, h);
    faceParts(b, wear, h);
  });
}

/** Nose, ears, eyes, brows and lips, in head units. */
function face(b: MeshBuilder, f: HumanFrame, h: Skin, own: LoftOptions): void {
  b.detail(1, () => {
    // Nose with a bridge, ears.
    b.tube(
      [
        { p: [0, 0.2, 0.76], r: [0.07, 0.05] },
        { p: [0, 0.0, 0.87], r: [0.085, 0.08] },
        { p: [0, -0.17, 0.96], r: [f.female ? 0.1 : 0.135, 0.09] },
        { p: [0, -0.25, 0.84], r: [0.09, 0.05] },
      ],
      h,
      { ...own, seg: 6, capEnd: true },
    );
    for (const x of [-1, 1]) {
      b.ball([x * 0.77, -0.06, -0.06], [0.07, 0.2, 0.13], h, { ...own, seg: 6 });
    }
  });
  b.detail(0, () => {
    for (const x of [-1, 1]) {
      b.ball([x * 0.29, 0.1, 0.71], [0.13, 0.085, 0.09], h, { slot: "bone", seg: 7 });
      b.ball([x * 0.285, 0.1, 0.775], [0.062, 0.074, 0.04], h, { slot: "dark", seg: 6 });
      b.tube(
        [
          { p: [x * 0.1, 0.24, 0.8], r: [0.035, 0.03] },
          { p: [x * 0.3, 0.31, 0.77], r: [0.05, 0.04] },
          { p: [x * 0.52, 0.22, 0.6], r: [0.02, 0.02] },
        ],
        h,
        { slot: "hair", tile: "hair", seg: 5, up: [0, 1, 0] },
      );
    }
    b.tube(
      [
        { p: [-0.2, -0.45, 0.76], r: [0.02, 0.012] },
        { p: [0, -0.44, 0.83], r: [0.05, 0.035] },
        { p: [0.2, -0.45, 0.76], r: [0.02, 0.012] },
      ],
      h,
      { slot: "trim", seg: 5, up: [0, 1, 0] },
    );
  });
}

/** The face of a chort: a pig's snout, ears like burdock leaves and a grin. In head units. */
function snout(b: MeshBuilder, h: Skin, own: LoftOptions): void {
  b.tube(
    [
      { p: [0, 0.02, 0.6], r: [0.34, 0.26] },
      { p: [0, -0.1, 0.95], r: [0.27, 0.22] },
      { p: [0, -0.1, 1.2], r: [0.25, 0.21] },
      { p: [0, -0.09, 1.26], r: [0.29, 0.25] },
    ],
    h,
    { ...own, seg: 9 },
  );
  // The bare pink end of the snout with two holes.
  b.ball([0, -0.09, 1.27], [0.26, 0.22, 0.05], h, { slot: "cloth2", seg: 9 });
  b.detail(1, () => {
    for (const x of [-1, 1]) {
      b.ball([x * 0.095, -0.08, 1.31], [0.05, 0.075, 0.03], h, { slot: "dark", seg: 5 });
      b.tube(
        [
          { p: [x * 0.66, 0.2, -0.05], r: [0.2, 0.09] },
          { p: [x * 1.12, 0.42, -0.12], r: [0.32, 0.07] },
          { p: [x * 1.62, 0.46, -0.24], r: [0.2, 0.05] },
          { p: [x * 1.98, 0.36, -0.34], r: [0.02, 0.02] },
        ],
        h,
        { ...own, seg: 7, up: [0, 0, 1] },
      );
      b.tube(
        [
          { p: [x * 0.12, 0.36, 0.76], r: [0.05, 0.05] },
          { p: [x * 0.34, 0.47, 0.72], r: [0.08, 0.06] },
          { p: [x * 0.58, 0.36, 0.52], r: [0.03, 0.03] },
        ],
        h,
        { slot: "hair", tile: "hair", seg: 5, up: [0, 1, 0] },
      );
    }
    b.tube(
      [
        { p: [-0.46, -0.3, 0.62], r: [0.02, 0.015] },
        { p: [-0.2, -0.5, 0.78], r: [0.045, 0.03] },
        { p: [0.2, -0.5, 0.78], r: [0.045, 0.03] },
        { p: [0.5, -0.26, 0.6], r: [0.02, 0.015] },
      ],
      h,
      { slot: "dark", seg: 5, up: [0, 1, 0] },
    );
  });
}

/** Everything here is in head units: 1 = the head's radius, 0 = the ear line. */
function hairParts(b: MeshBuilder, wear: HumanOutfit, j: J, h: Skin): void {
  const strand: LoftOptions = { slot: "hair", tile: "hair", density: 7 };
  const covered = !["none", "wreath", "horns", "circlet", "antlers", "goggles"].includes(wear.hat);
  const cap = (low: number, puff: number) =>
    b.column(
      [
        [low, 0.6 + puff, 0.05, 0.86 + puff, -0.08],
        [-0.1, 0.74 + puff, 0.12, 0.92 + puff, -0.06],
        [0.3, 0.8 + puff, 0.5, 0.95 + puff, -0.05],
        [0.62, 0.74 + puff, 0.84 + puff, 0.86 + puff, -0.05],
        [0.94, 0.46 + puff, 0.5 + puff, 0.54 + puff, -0.06],
        [1.08 + puff, 0.02, 0.02, 0.02, -0.06],
      ],
      h,
      { ...strand, seg: 12 },
    );
  /** Falls from the head down the back; the lower end hangs on the cloak joint, so it sways. */
  const fall = (length: number, width: number, thick: number, rag: number) => {
    const back: Skin = [j("head"), j("cloak"), 0.75];
    b.loft(
      Array.from({ length: 6 }, (_, i) => {
        const t = i / 5;
        const y = lerp(0.35, -length, t);
        const w = width * (1 - 0.45 * t ** 2) * (1 + rag * Math.sin(i * 2.4) * 0.12);
        return {
          c: [0, y, lerp(-0.5, -1.02, Math.min(1, t * 1.6)) - 0.1 * t] as V3,
          u: [Math.max(w, 0.02), 0, 0] as V3,
          v: [0, 0, thick * (1 - 0.6 * t)] as V3,
          skin: t < 0.3 ? h : t < 0.6 ? ([j("head"), j("cloak"), 0.35] as Skin) : back,
        };
      }),
      { ...strand, seg: 9, capEnd: true },
    );
  };
  b.part(`hair.${wear.hair}`, () => {
    switch (wear.hair) {
      case "oseledets":
        if (covered) break;
        // The Cossack forelock: a shaved head with one long lock thrown over the ear.
        b.tube(
          [
            { p: [0.02, 0.98, 0.12], r: [0.2, 0.05] },
            { p: [0.16, 1.1, 0.16], r: [0.2, 0.09] },
            { p: [0.5, 0.98, 0.1], r: [0.17, 0.09] },
            { p: [0.8, 0.55, 0.06], r: [0.14, 0.08] },
            { p: [0.93, 0.0, 0.12], r: [0.1, 0.06] },
            { p: [0.9, -0.45, 0.2], r: [0.03, 0.02] },
          ],
          h,
          { ...strand, seg: 7, capEnd: true, up: [0, 0, 1] },
        );
        break;
      case "short":
        if (!covered) cap(-0.42, 0.04);
        break;
      case "long":
        if (!covered) cap(-0.5, 0.07);
        fall(2.3, 0.8, 0.34, 0.6);
        break;
      case "wild":
        if (!covered) cap(-0.5, 0.14);
        fall(3.4, 1.0, 0.42, 1);
        b.detail(1, () => {
          for (const x of [-1, 1]) {
            b.tube(
              [
                { p: [x * 0.7, 0.55, 0.3], r: [0.12, 0.2] },
                { p: [x * 0.92, -0.2, 0.38], r: [0.1, 0.2] },
                { p: [x * 0.9, -1.1, 0.42], r: [0.08, 0.16] },
                { p: [x * 0.82, -1.9, 0.5], r: [0.02, 0.04] },
              ],
              h,
              { ...strand, seg: 6 },
            );
          }
        });
        break;
      case "willow":
        // Hair of willow branches: long separate strands to the waist.
        if (!covered) cap(-0.5, 0.12);
        for (let i = 0; i < 9; i++) {
          const a = lerp(-0.82, 0.82, i / 8) * Math.PI;
          const x = Math.sin(a);
          const z = -Math.cos(a);
          const l = 3.2 + 0.7 * Math.sin(i * 2.1);
          const nodes: Array<{ p: V3; r: number | readonly [number, number] }> = [
            { p: [x * 0.72, 0.6, z * 0.72 - 0.05], r: [0.17, 0.12] },
            { p: [x * 1.02, -0.2, z * 0.98 - 0.08], r: [0.16, 0.1] },
            { p: [x * 1.12, -1.4, z * 1.14 - 0.1], r: [0.13, 0.08] },
            { p: [x * 1.16, -l, z * 1.25 - 0.1], r: 0.02 },
          ];
          const loose: Skin = [j("head"), j("cloak"), 0.4];
          b.tube(
            nodes.map((n, k) => ({ ...n, skin: k < 2 ? h : loose })),
            h,
            { ...strand, seg: 5 },
          );
        }
        break;
      case "braid": {
        // A thick braid comes round the neck and lies on the chest, where it is seen.
        if (!covered) {
          cap(-0.42, 0.05);
          fall(1.0, 1.0, 0.36, 1);
        }
        const way: V3[] = [
          [0.35, -0.35, -0.85],
          [0.78, -0.95, -0.5],
          [0.92, -1.45, 0.12],
          [0.82, -2.1, 0.78],
          [0.74, -2.9, 1.06],
          [0.7, -3.7, 1.12],
          [0.66, -4.3, 1.02],
        ];
        const at = (t: number): V3 => {
          const x = Math.min(t, 0.9999) * (way.length - 1);
          const n = Math.floor(x);
          return mix3(way[n] as V3, way[n + 1] as V3, x - n);
        };
        const knots = b.lod === 0 ? 10 : 6;
        b.tube(
          Array.from({ length: knots * 2 + 1 }, (_, i) => {
            const t = i / (knots * 2);
            const fat = i % 2 === 0 ? 0.17 : 0.27;
            return {
              p: at(t),
              r: t > 0.97 ? 0.06 : fat * (1 - 0.3 * t),
              skin: (t < 0.22 ? h : t < 0.4 ? [j("head"), j("chest"), (t - 0.22) / 0.18] : [j("chest")]) as Skin,
            };
          }),
          h,
          { ...strand, seg: 6 },
        );
        b.ball(at(0.93), [0.22, 0.12, 0.2], [j("chest")], { slot: "trim", seg: 6 });
        break;
      }
      case "bun":
        if (!covered) cap(-0.4, 0.04);
        b.ball([0, 0.35, -1.02], [0.36, 0.34, 0.32], h, strand);
        break;
      default:
        break;
    }
  });
}

function beardParts(b: MeshBuilder, wear: HumanOutfit, h: Skin): void {
  const strand: LoftOptions = { slot: "hair", tile: "hair", density: 7 };
  const moustache = (drop: number, thick: number) => {
    for (const x of [-1, 1]) {
      b.tube(
        [
          { p: [x * 0.02, -0.31, 0.88], r: [thick, thick * 0.8] },
          { p: [x * 0.22, -0.38, 0.85], r: [thick * 1.1, thick] },
          { p: [x * 0.42, -0.5 - drop * 0.3, 0.72], r: [thick * 0.8, thick * 0.8] },
          { p: [x * 0.47, -0.62 - drop, 0.7], r: 0.02 },
        ],
        h,
        { ...strand, seg: 6, up: [0, 1, 0] },
      );
    }
  };
  const beard = (length: number, wide: number) =>
    b.column(
      [
        [-0.12, 0.72, 0.4, -0.1, 0.05],
        [-0.42, 0.66 * wide, 0.88, 0.0, 0.02],
        [-0.8, 0.54 * wide, 0.94, 0.0, 0],
        [lerp(-0.8, -length, 0.6), 0.36 * wide, 0.8, -0.1, 0.04],
        [-length, 0.05, 0.56, -0.4, 0.06],
      ],
      h,
      { ...strand, seg: 10, capEnd: true },
    );
  b.part(`beard.${wear.beard}`, () => {
    if (wear.beard === "moustache") moustache(0.15, 0.09);
    if (wear.beard === "long-moustache") moustache(0.95, 0.11);
    if (wear.beard === "beard") {
      moustache(0.1, 0.09);
      beard(1.25, 1);
    }
    if (wear.beard === "long-beard") {
      moustache(0.4, 0.1);
      beard(2.4, 1.05);
    }
  });
}

function hatParts(b: MeshBuilder, wear: HumanOutfit, h: Skin): void {
  const crown = (z = -0.05) => z;
  b.part(`hat.${wear.hat}`, () => {
    switch (wear.hat) {
      case "papakha":
        b.column(
          [
            [0.28, 0.84, 0.9, 0.98, crown()],
            [0.42, 0.96, 1.0, 1.06, crown()],
            [0.85, 0.98, 1.0, 1.08, crown()],
            [1.22, 0.9, 0.92, 0.98, crown()],
            [1.34, 0.7, 0.72, 0.76, crown()],
          ],
          h,
          { slot: "dark", tile: "fur", density: 9, seg: 12, capEnd: true },
        );
        b.tube(
          [
            { p: [0.2, 1.34, 0.0], r: [0.6, 0.3] },
            { p: [0.6, 1.36, -0.05], r: [0.42, 0.26] },
            { p: [1.0, 1.0, -0.05], r: [0.26, 0.16] },
            { p: [1.12, 0.45, -0.02], r: [0.06, 0.05] },
          ],
          h,
          { slot: "trim", tile: "weave", density: 9, seg: 7, capEnd: true, capStart: true },
        );
        break;
      case "sash-hat":
        b.column(
          [
            [0.3, 0.82, 0.88, 0.96, crown()],
            [0.38, 0.95, 1.0, 1.06, crown()],
            [0.62, 0.95, 1.0, 1.06, crown()],
            [0.66, 0.84, 0.88, 0.94, crown()],
          ],
          h,
          { slot: "dark", tile: "fur", density: 9, seg: 12 },
        );
        b.column(
          [
            [0.62, 0.84, 0.88, 0.94, crown()],
            [1.1, 0.7, 0.72, 0.8, -0.08],
            [1.5, 0.3, 0.3, 0.36, -0.2],
            [1.58, 0.03, 0.03, 0.03, -0.24],
          ],
          h,
          { slot: "cloth", tile: "weave", density: 8, seg: 10 },
        );
        break;
      case "helmet":
      case "war-helmet": {
        const war = wear.hat === "war-helmet";
        // A pointed helmet of the old Rus kind, with a nose guard; the war one adds a mail curtain.
        b.column(
          [
            [0.2, 0.86, 0.92, 1.0, crown()],
            [0.32, 0.87, 0.94, 1.02, crown()],
            [0.7, 0.78, 0.84, 0.92, crown()],
            [1.1, 0.48, 0.52, 0.58, crown()],
            [1.45, 0.17, 0.18, 0.19, crown()],
            [1.95, 0.035, 0.035, 0.035, crown()],
          ],
          h,
          { slot: "metal", tile: "steel", density: 6, seg: 12, capEnd: true },
        );
        b.column(
          [
            [0.16, 0.89, 0.95, 1.03, crown()],
            [0.36, 0.9, 0.96, 1.04, crown()],
          ],
          h,
          { slot: "metal2", tile: "steel", density: 6, seg: 12 },
        );
        b.box([0, 0.0, 0.93], [0.13, 0.52, 0.07], h, { slot: "metal2", tile: "steel" });
        if (war) {
          b.column(
            [
              [0.25, 0.86, 0.3, 1.0, -0.06],
              [-0.3, 0.88, 0.42, 1.04, -0.06],
              [-0.95, 1.12, 0.95, 1.12, -0.04],
              [-1.18, 1.36, 1.1, 1.24, -0.04],
            ],
            h,
            { slot: "metal", tile: "mail", density: 9, seg: 12 },
          );
          b.tube(
            [
              { p: [0, 1.9, -0.05], r: 0.05 },
              { p: [0, 2.3, -0.12], r: [0.12, 0.2] },
              { p: [0, 2.35, -0.55], r: [0.12, 0.26] },
              { p: [0, 1.8, -1.0], r: [0.03, 0.06] },
            ],
            h,
            { slot: "trim", tile: "hair", density: 8, seg: 7 },
          );
        }
        break;
      }
      case "hood":
        b.column(
          [
            [-1.35, 1.2, 0.98, 1.2, -0.02],
            [-0.95, 0.96, 0.92, 1.12, -0.04],
            [-0.4, 0.92, 0.55, 1.12, -0.08],
            [0.1, 0.94, 0.5, 1.12, -0.08],
            [0.6, 0.9, 0.86, 1.1, -0.06],
            [1.02, 0.6, 0.72, 0.9, -0.12],
            [1.22, 0.04, 0.04, 0.04, -0.3],
          ],
          h,
          { slot: "cloth", tile: "weave", density: 9, seg: 13 },
        );
        break;
      case "wreath":
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const flower = i % 3 === 0;
          b.ball(
            [Math.sin(a) * 0.84, 0.5 + (i % 2) * 0.09, Math.cos(a) * 0.9 - 0.05],
            flower ? 0.21 : [0.2, 0.13, 0.17],
            h,
            { slot: flower ? "trim" : "cloth2", tile: "feathers", density: 9, seg: 5 },
          );
        }
        break;
      case "fur-hat":
        b.column(
          [
            [0.18, 0.86, 0.92, 1.0, crown()],
            [0.26, 1.08, 1.12, 1.18, crown()],
            [0.58, 1.1, 1.14, 1.2, crown()],
            [0.68, 0.9, 0.94, 1.0, crown()],
          ],
          h,
          { slot: "hair", tile: "fur", density: 9, seg: 12 },
        );
        b.column(
          [
            [0.62, 0.88, 0.92, 0.98, crown()],
            [1.0, 0.68, 0.7, 0.76, crown()],
            [1.2, 0.04, 0.04, 0.04, crown()],
          ],
          h,
          { slot: "cloth", tile: "embroidery", density: 6, seg: 10 },
        );
        break;
      case "scarf":
        // A kerchief tied behind the head.
        b.column(
          [
            [-0.45, 0.66, 0.1, 0.94, -0.08],
            [0.05, 0.8, 0.2, 1.0, -0.07],
            [0.4, 0.82, 0.88, 1.0, -0.06],
            [0.78, 0.66, 0.7, 0.84, -0.06],
            [1.06, 0.04, 0.04, 0.04, -0.08],
          ],
          h,
          { slot: "trim", tile: "embroidery", density: 6, seg: 12 },
        );
        b.tube(
          [
            { p: [0, -0.3, -0.95], r: [0.2, 0.12] },
            { p: [0.06, -0.8, -1.12], r: [0.24, 0.06] },
            { p: [0.1, -1.4, -1.15], r: [0.08, 0.03] },
          ],
          h,
          { slot: "trim", tile: "embroidery", density: 6, seg: 6 },
        );
        break;
      case "goggles":
        b.column(
          [
            [0.4, 0.82, 0.88, 0.98, crown()],
            [0.62, 0.79, 0.86, 0.95, crown()],
          ],
          h,
          { slot: "leather", tile: "leather", density: 8, seg: 12 },
        );
        for (const x of [-1, 1]) {
          b.tube(
            [
              { p: [x * 0.34, 0.54, 0.78], r: 0.22 },
              { p: [x * 0.35, 0.56, 1.02], r: 0.24 },
            ],
            h,
            { slot: "metal2", tile: "steel", density: 8, seg: 9, capEnd: false },
          );
          b.ball([x * 0.35, 0.56, 1.0], [0.19, 0.19, 0.07], h, { slot: "glow", seg: 8 });
        }
        break;
      case "wide-hat":
        b.column(
          [
            [0.38, 1.75, 1.7, 1.75, crown()],
            [0.46, 1.72, 1.68, 1.72, crown()],
            [0.52, 0.92, 0.96, 1.02, crown()],
            [1.0, 0.78, 0.82, 0.88, crown()],
            [1.22, 0.62, 0.64, 0.7, crown()],
          ],
          h,
          { slot: "leather", tile: "leather", density: 5, seg: 14, capEnd: true, capStart: true, keepRings: true },
        );
        break;
      case "circlet":
        b.column(
          [
            [0.42, 0.83, 0.89, 0.99, crown()],
            [0.6, 0.82, 0.88, 0.97, crown()],
          ],
          h,
          { slot: "metal2", tile: "steel", density: 6, seg: 12 },
        );
        for (let i = -2; i <= 2; i++) {
          b.box(
            [i * 0.24, 0.78 - Math.abs(i) * 0.07, 0.86 - Math.abs(i) * 0.09],
            [0.09, 0.42 - Math.abs(i) * 0.08, 0.05],
            h,
            {
              slot: "metal2",
              taper: 0.2,
            },
          );
        }
        b.ball([0, 0.55, 0.92], 0.09, h, { slot: "glow", seg: 6 });
        break;
      case "horns":
        for (const x of [-1, 1]) {
          b.tube(
            [
              { p: [x * 0.36, 0.7, 0.35], r: 0.17 },
              { p: [x * 0.58, 1.1, 0.42], r: 0.14 },
              { p: [x * 0.74, 1.5, 0.25], r: 0.09 },
              { p: [x * 0.66, 1.85, 0.0], r: 0.015 },
            ],
            h,
            { slot: "bone", tile: "bark", density: 6, seg: 7 },
          );
        }
        break;
      case "stump":
        buildStump(b, h);
        break;
      case "antlers":
        for (const x of [-1, 1]) {
          const beam: V3[] = [
            [x * 0.3, 0.8, 0.1],
            [x * 0.75, 1.5, -0.1],
            [x * 1.25, 2.1, 0.05],
            [x * 1.35, 2.9, 0.35],
          ];
          b.tube(
            beam.map((p, i) => ({ p, r: [0.16, 0.13, 0.1, 0.02][i] as number })),
            h,
            { slot: "bone", tile: "bark", density: 6, seg: 6 },
          );
          for (const [from, tip] of [
            [1, [x * 0.7, 2.1, 0.45]],
            [2, [x * 1.95, 2.55, -0.2]],
            [2, [x * 0.95, 2.75, 0.5]],
          ] as Array<[number, V3]>) {
            b.tube(
              [
                { p: beam[from] as V3, r: 0.1 },
                { p: tip, r: 0.015 },
              ],
              h,
              { slot: "bone", tile: "bark", density: 6, seg: 5 },
            );
          }
        }
        break;
      default:
        break;
    }
  });
}

function faceParts(b: MeshBuilder, wear: HumanOutfit, h: Skin): void {
  b.part(`face.${wear.face}`, () => {
    if (wear.face === "gas-mask") {
      b.column(
        [
          [-0.86, 0.3, 0.86, 0.0, 0.04],
          [-0.55, 0.58, 0.96, 0.0, 0.02],
          [-0.1, 0.72, 0.9, 0.0, 0],
          [0.32, 0.72, 0.88, 0.0, -0.02],
          [0.46, 0.5, 0.7, 0.0, -0.02],
        ],
        h,
        { slot: "dark", tile: "leather", density: 8, seg: 12 },
      );
      for (const x of [-1, 1]) {
        b.tube(
          [
            { p: [x * 0.31, 0.12, 0.76], r: 0.23 },
            { p: [x * 0.33, 0.12, 0.95], r: 0.22 },
          ],
          h,
          { slot: "metal", tile: "steel", density: 8, seg: 9 },
        );
        b.ball([x * 0.33, 0.12, 0.92], [0.18, 0.18, 0.07], h, { slot: "glow", seg: 7 });
      }
      b.tube(
        [
          { p: [0, -0.42, 0.85], r: 0.25 },
          { p: [0, -0.52, 1.12], r: 0.28 },
          { p: [0, -0.62, 1.4], r: 0.27 },
        ],
        h,
        { slot: "metal", tile: "steel", density: 8, seg: 9, capEnd: true, up: [0, 1, 0] },
      );
    }
    if (wear.face === "bandana") {
      b.column(
        [
          [-1.1, 0.3, 0.8, 0.2, 0.02],
          [-0.75, 0.6, 0.86, 0.62, 0.02],
          [-0.15, 0.75, 0.93, 0.92, 0],
          [-0.04, 0.72, 0.84, 0.88, 0],
        ],
        h,
        { slot: "trim", tile: "weave", density: 9, seg: 12 },
      );
    }
    if (wear.face === "tusks") {
      for (const x of [-1, 1]) {
        b.tube(
          [
            { p: [x * 0.28, -0.52, 0.76], r: 0.085 },
            { p: [x * 0.36, -0.34, 0.96], r: 0.065 },
            { p: [x * 0.36, -0.08, 0.98], r: 0.012 },
          ],
          h,
          { slot: "bone", seg: 6 },
        );
      }
    }
  });
}

function clothes(b: MeshBuilder, f: HumanFrame, wear: HumanOutfit, j: J, seated: boolean): void {
  const { s } = f;
  const t = trunk(f, j);
  const upper = (puff: number) => trunkRows(f, puff);
  const sleeves = (o: LoftOptions, radii: readonly number[], to = 1) => {
    for (const side of sides) b.tube(armPath(f, j, side, radii, to), [0], { seg: 9, ...o, capEnd: true });
  };
  /** The flared lower part of a coat or a dress. Each side follows its own leg, so it opens in a stride. */
  const flare = (o: LoftOptions, to: number, spread: number, open: boolean) => {
    const rows = trunkRows(f, 0.02);
    const waist = rows[2] as Row;
    const n = 6;
    const bottom = lerp(f.hipY, f.ankleY, to);
    for (const [side, arc] of open || seated
      ? ([
          ["R", [0.52, 0.98]],
          ["L", [0.02, 0.48]],
        ] as const)
      : ([["", [0, 1]]] as const)) {
      b.loft(
        Array.from({ length: n + 1 }, (_, i) => {
          const k = i / n;
          const y = lerp(waist[0], bottom, k);
          const grow = 1 + spread * k ** 0.85;
          const legJoint = y > f.kneeY ? 1 : 0;
          const leg = side || "R";
          const w = Math.min(0.62, k * 1.05);
          const skin: Skin = side
            ? legJoint
              ? [j("hips"), j(`leg${leg}`), w]
              : [j(`leg${leg}`), j(`knee${leg}`), 0.35]
            : [j("hips"), j("cloak2"), Math.min(0.35, k * 0.4)];
          return {
            c: [0, y, 0] as V3,
            u: [waist[1] * grow, 0, 0] as V3,
            v: [0, 0, waist[2] * grow * 1.05] as V3,
            back: ((waist[3] as number) * 1.1) / waist[2],
            skin,
          };
        }),
        { seg: open || seated ? 7 : 14, ...o, arc, keepRings: true },
      );
    }
  };
  const belt = (y: number, height: number, puff: number, o: LoftOptions) => {
    const rows = trunkRows(f, puff);
    const near = rows[3] as Row;
    b.column(
      [
        [y - height * s, near[1] * 1.02, near[2] * 1.02, near[3]],
        [y, near[1] * 1.05, near[2] * 1.06, (near[3] as number) * 1.05],
        [y + height * s, near[1], near[2], near[3]],
      ],
      t,
      { seg: 13, ...o },
    );
  };
  const waistY = lerp(f.hipY, f.neckY, 0.24);

  b.part(`torso.${wear.torso}`, () => {
    switch (wear.torso) {
      case "zhupan": {
        const cloth: LoftOptions = { slot: "cloth", tile: "weave", density: 6 };
        b.column(upper(0.018), t, { ...cloth, seg: 14 });
        flare(cloth, 0.62, 0.62, true);
        // Wide sleeves gathered into cuffs.
        sleeves(cloth, [0.075, 0.088, 0.085, 0.082, 0.086, 0.088, 0.05], 0.92);
        belt(waistY, 0.045, 0.026, { slot: "trim", tile: "embroidery", density: 5 });
        b.tube(
          [
            { p: [0.12 * s, waistY, 0.12 * s], r: [0.05 * s, 0.02 * s] },
            { p: [0.15 * s, waistY - 0.16 * s, 0.17 * s], r: [0.05 * s, 0.014 * s] },
            { p: [0.16 * s, waistY - 0.34 * s, 0.19 * s], r: [0.06 * s, 0.01 * s] },
          ],
          [j("hips"), j("legL"), 0.4],
          { slot: "trim", tile: "embroidery", density: 5, seg: 6, capEnd: true },
        );
        b.detail(1, () => {
          const collar = trunkRows(f, 0.024)[8] as Row;
          b.column(
            [
              [f.neckY - 0.03 * s, collar[1] * 1.15, collar[2] * 1.2, collar[3]],
              [f.neckY + 0.05 * s, collar[1] * 1.02, collar[2] * 1.05, collar[3]],
            ],
            [j("chest")],
            { slot: "cloth2", tile: "weave", density: 6, seg: 10 },
          );
        });
        b.detail(0, () => {
          for (let i = 0; i < 5; i++) {
            const y = lerp(waistY + 0.07 * s, f.shoulderY - 0.02 * s, i / 4);
            b.ball([0, y, (0.128 + 0.012 * Math.sin(i)) * s * Math.sqrt(f.build.bulk)], 0.012 * s, t(y), {
              slot: "metal2",
              seg: 5,
            });
          }
        });
        break;
      }
      case "shirt": {
        // An embroidered linen shirt.
        const linen: LoftOptions = { slot: "cloth2", tile: "weave", density: 7 };
        b.column(upper(0.012), t, { ...linen, seg: 14 });
        flare({ ...linen }, 0.2, 0.2, false);
        sleeves(linen, [0.068, 0.078, 0.074, 0.07, 0.073, 0.075, 0.042], 0.95);
        for (const side of sides) {
          const cuff = armPath(f, j, side, [0, 0.075, 0.075, 0, 0, 0, 0.05], 0.95);
          b.tube(
            [cuff[1], cuff[2]].map((n) => ({ ...(n as { p: V3; skin: Skin }), r: 0.082 * f.limb })),
            [0],
            {
              slot: "cloth2",
              tile: "embroidery",
              density: 6,
              seg: 9,
            },
          );
        }
        const chest = trunkRows(f, 0.02);
        b.column([chest[4], chest[5], chest[6]] as Row[], t, {
          slot: "cloth2",
          tile: "embroidery",
          density: 6,
          seg: 8,
          arc: [0.38, 0.62],
        });
        belt(waistY, 0.03, 0.018, { slot: "trim", tile: "embroidery", density: 6 });
        break;
      }
      case "mail":
      case "lamellar": {
        const mail: LoftOptions = { slot: "metal", tile: "mail", density: 7 };
        b.column(upper(0.02), t, { ...mail, seg: 14 });
        flare(mail, 0.36, 0.34, true);
        sleeves(mail, [0.076, 0.084, 0.076, 0.066, 0.064, 0.06, 0.05], 0.55);
        const under = armPath(f, j, "R", [], 1);
        for (const side of sides) {
          const path = side === "R" ? under : armPath(f, j, side, [], 1);
          b.tube(
            [path[5], path[6]].map((n, i) => ({ ...(n as { p: V3; skin: Skin }), r: (i ? 0.04 : 0.056) * f.limb })),
            [0],
            { slot: "leather", tile: "leather", density: 7, seg: 8 },
          );
        }
        if (wear.torso === "lamellar") {
          const rows = trunkRows(f, 0.034).slice(2, 8);
          b.column(rows, t, { slot: "metal", tile: "lamellar", density: 5, seg: 14 });
          flare({ slot: "metal", tile: "lamellar", density: 5 }, 0.3, 0.42, true);
        }
        belt(waistY, 0.026, 0.036, { slot: "leather", tile: "leather", density: 7 });
        b.detail(1, () =>
          b.box([0, waistY, (0.15 + 0.03) * s * Math.sqrt(f.build.bulk)], [0.05 * s, 0.05 * s, 0.02 * s], t(waistY), {
            slot: "metal2",
          }),
        );
        break;
      }
      case "cuirass": {
        const cloth: LoftOptions = { slot: "cloth", tile: "weave", density: 6 };
        b.column(upper(0.012), t, { ...cloth, seg: 14 });
        flare(cloth, 0.5, 0.5, true);
        sleeves(cloth, [0.07, 0.078, 0.074, 0.068, 0.07, 0.07, 0.048], 0.95);
        const plate: LoftOptions = { slot: "metal", tile: "steel", density: 4 };
        const rows = trunkRows(f, 0.036);
        const ridge = rows.slice(3, 8).map((r) => [r[0], r[1], r[2] * 1.1, r[3], 0, 2.3] as Row);
        b.column(ridge, t, { ...plate, seg: 14 });
        // Tassets: overlapping hip plates.
        for (let i = 0; i < 3; i++) {
          const y = f.hipY + (0.1 - i * 0.055) * s;
          const k = 1.06 + i * 0.07;
          const hip = rows[1] as Row;
          b.column(
            [
              [y + 0.035 * s, hip[1] * k * 0.94, hip[2] * k * 0.96, (hip[3] as number) * k * 0.96],
              [y - 0.035 * s, hip[1] * k, hip[2] * k * 1.05, (hip[3] as number) * k * 1.03],
            ],
            [j("hips")],
            { ...plate, seg: 14 },
          );
        }
        for (const side of sides) {
          const path = armPath(f, j, side, [], 1);
          b.tube(
            [path[4], path[5], path[6]].map((n, i) => ({
              ...(n as { p: V3; skin: Skin }),
              r: ([0.07, 0.066, 0.05][i] as number) * f.limb,
            })),
            [0],
            { ...plate, seg: 9 },
          );
        }
        b.detail(1, () => {
          b.at(
            place([
              0,
              lerp(f.hipY, f.neckY, 0.66),
              (f.female ? 0.178 : 0.176) * s * lerp(1, Math.sqrt(f.build.bulk), 0.8),
            ]),
            () =>
              b.plate(
                [
                  [0, 0.06 * s],
                  [0.04 * s, 0],
                  [0, -0.075 * s],
                  [-0.04 * s, 0],
                ],
                0.02 * s,
                [j("chest")],
                { slot: "metal2" },
              ),
          );
        });
        belt(waistY, 0.03, 0.04, { slot: "trim", tile: "embroidery", density: 6 });
        break;
      }
      case "field-jacket": {
        const canvas: LoftOptions = { slot: "cloth", tile: "weave", density: 8 };
        b.column(upper(0.024), t, { ...canvas, seg: 13 });
        flare(canvas, 0.24, 0.2, true);
        sleeves(canvas, [0.072, 0.08, 0.073, 0.066, 0.069, 0.066, 0.048], 0.94);
        // Straps, pouches and a gauge on the chest.
        const z = 0.155 * s * lerp(1, Math.sqrt(f.build.bulk), 0.8);
        const c: Skin = [j("chest")];
        for (const x of [-1, 1]) {
          b.box([x * 0.085 * s, lerp(f.hipY, f.neckY, 0.68), z * 0.98], [0.035 * s, 0.24 * s, 0.022 * s], c, {
            slot: "leather",
            tile: "leather",
            density: 8,
            rot: [-0.12, 0, x * 0.08],
          });
          b.box([x * 0.1 * s, waistY - 0.01 * s, z * 0.95], [0.085 * s, 0.1 * s, 0.055 * s], t(waistY), {
            slot: "leather",
            tile: "leather",
            density: 8,
          });
        }
        b.box([0.075 * s, lerp(f.hipY, f.neckY, 0.6), z * 1.06], [0.075 * s, 0.08 * s, 0.04 * s], c, {
          slot: "metal2",
          tile: "steel",
        });
        b.detail(0, () =>
          b.ball([0.075 * s, lerp(f.hipY, f.neckY, 0.6), z * 1.2], [0.026 * s, 0.026 * s, 0.01 * s], c, {
            slot: "glow",
            seg: 7,
          }),
        );
        belt(waistY, 0.024, 0.03, { slot: "leather", tile: "leather", density: 8 });
        // A raised collar.
        const neck = trunkRows(f, 0.03)[8] as Row;
        b.column(
          [
            [f.neckY - 0.05 * s, neck[1] * 1.35, neck[2] * 1.3, (neck[3] as number) * 1.25],
            [f.neckY + 0.045 * s, neck[1] * 1.2, neck[2] * 1.15, (neck[3] as number) * 1.3],
          ],
          [j("chest")],
          { ...canvas, seg: 10 },
        );
        break;
      }
      case "dress":
      case "robe": {
        const robe = wear.torso === "robe";
        const cloth: LoftOptions = { slot: robe ? "cloth" : "cloth2", tile: "weave", density: 6 };
        b.column(upper(robe ? 0.022 : 0.012), t, { ...cloth, seg: 14 });
        flare(cloth, 0.9, robe ? 0.95 : 0.8, seated);
        sleeves(
          cloth,
          robe ? [0.075, 0.084, 0.082, 0.082, 0.09, 0.1, 0.125] : [0.06, 0.066, 0.06, 0.055, 0.058, 0.062, 0.05],
          0.88,
        );
        if (!robe) {
          // A dark corset over the linen, with embroidery at the hem.
          b.column(trunkRows(f, 0.022).slice(2, 6), t, { slot: "cloth", tile: "embroidery", density: 6, seg: 14 });
        }
        belt(waistY, robe ? 0.04 : 0.026, 0.03, { slot: "trim", tile: "embroidery", density: 6 });
        break;
      }
      case "rags": {
        const cloth: LoftOptions = { slot: "cloth", tile: "weave", density: 6 / s };
        // One-shouldered hide; women get a full top.
        b.column(trunkRows(f, 0.016).slice(1, f.female ? 7 : 6), t, { ...cloth, seg: 13 });
        flare(cloth, 0.4, 0.3, true);
        belt(waistY, 0.03, 0.024, { slot: "leather", tile: "leather", density: 6 / s });
        break;
      }
      default:
        break;
    }
  });

  b.part(`legs.${wear.legs}`, () => {
    const legs = (o: LoftOptions, radii: readonly number[], to: number) => {
      for (const side of sides) b.tube(legPath(f, j, side, radii, to), [0], { seg: 9, ...o });
      b.column(trunkRows(f, 0.01).slice(0, 3), [j("hips")], { ...o, seg: 11, capStart: true });
    };
    if (wear.legs === "sharovary") {
      // Baggy trousers: widest below the knee, gathered into the boot.
      legs({ slot: "cloth", tile: "weave", density: 6 }, [0.1, 0.12, 0.128, 0.13, 0.132, 0.124, 0.07], 0.62);
    }
    if (wear.legs === "trousers") {
      legs({ slot: "leather", tile: "weave", density: 8 }, [0.09, 0.098, 0.084, 0.07, 0.07, 0.068, 0.05], 0.9);
    }
    if (wear.legs === "greaves") {
      legs({ slot: "leather", tile: "weave", density: 8 }, [0.09, 0.098, 0.08, 0.064, 0.064, 0.06, 0.045], 0.9);
      for (const side of sides) {
        const path = legPath(f, j, side, [], 1);
        b.tube(
          [path[4], path[5], path[6]].map((n, i) => ({
            ...(n as { p: V3; skin: Skin }),
            r: ([0.075, 0.074, 0.055][i] as number) * f.limb,
          })),
          [0],
          { slot: "metal", tile: "steel", density: 5, seg: 9 },
        );
        b.ball(
          [(side === "R" ? -1 : 1) * f.hipX * 1.06, f.kneeY, 0.03 * s],
          [0.066 * f.limb, 0.07 * f.limb, 0.065 * f.limb],
          [j(`knee${side}`)],
          {
            slot: "metal",
            tile: "steel",
            density: 5,
          },
        );
      }
    }
    if (wear.legs === "skirt") {
      legs({ slot: "leather", tile: "weave", density: 8 }, [0.088, 0.095, 0.078, 0.06, 0.06, 0.06, 0.045], 0.9);
      flare({ slot: "cloth", tile: "weave", density: 6 }, 0.55, 0.62, true);
    }
    if (wear.legs === "loincloth") {
      b.column(trunkRows(f, 0.012).slice(0, 3), [j("hips")], {
        slot: "leather",
        tile: "leather",
        density: 6 / s,
        seg: 11,
        capStart: true,
      });
      for (const z of [1, -1]) {
        b.sheet(
          [0, 1, 2].map((i) => ({
            points: [-1, 0, 1].map(
              (x) => [x * (0.1 + i * 0.01) * s, f.hipY + (0.04 - i * 0.17) * s, z * (0.12 + i * 0.012) * s] as V3,
            ),
            skin: [j("hips"), j(z > 0 ? "legL" : "legR"), i * 0.15] as Skin,
          })),
          { slot: "cloth", tile: "weave", density: 6 / s },
        );
      }
    }
  });

  b.part(`feet.${wear.feet}`, () => {
    if (wear.feet === "roots") buildRootFeet(b, f, j);
    for (const side of sides) {
      const x = (side === "R" ? -1 : 1) * f.hipX * 1.1;
      const foot: Skin = [j(`foot${side}`)];
      const k = f.limb;
      if (wear.feet === "boots") {
        const shaft = legPath(f, j, side, [], 1);
        b.tube(
          [
            {
              p: mix3((shaft[4] as { p: V3 }).p, (shaft[6] as { p: V3 }).p, 0.32),
              r: 0.074 * k,
              skin: [j(`knee${side}`)],
            },
            {
              p: mix3((shaft[4] as { p: V3 }).p, (shaft[6] as { p: V3 }).p, 0.42),
              r: 0.068 * k,
              skin: [j(`knee${side}`)],
            },
            {
              p: mix3((shaft[4] as { p: V3 }).p, (shaft[6] as { p: V3 }).p, 0.9),
              r: 0.049 * k,
              skin: [j(`knee${side}`)],
            },
            { p: [x, f.ankleY * 0.7, 0], r: [0.046 * k, 0.056 * k], skin: foot },
          ],
          foot,
          { slot: "leather", tile: "leather", density: 6, seg: 9 },
        );
      }
      if (wear.feet === "boots" || wear.feet === "bare") {
        const o: LoftOptions =
          wear.feet === "boots"
            ? { slot: "leather", tile: "leather", density: 6 }
            : { slot: "skin", tile: surfaceTile(f), density: 2 / s };
        b.loft(
          [
            [-0.075, 0.03, 0.028, 0.03],
            [-0.045, 0.045, 0.042, 0.043],
            [0.02, 0.048, 0.052, 0.052],
            [0.1, 0.056, 0.036, 0.036],
            [0.165, 0.045, 0.024, 0.025],
            [0.19, 0.02, 0.012, 0.018],
          ].map(([z, rx, ry, y]) => ({
            c: [x, (y as number) * k, (z as number) * k] as V3,
            u: [(rx as number) * k, 0, 0] as V3,
            v: [0, (ry as number) * k, 0] as V3,
            e: 2.6,
            skin: foot,
          })),
          { ...o, seg: 8, capStart: true, capEnd: true },
        );
      }
      if (wear.feet === "hooves") {
        b.column(
          [
            [0, 0.056 * k, 0.07 * k, 0.05 * k, 0.012 * k],
            [f.ankleY, 0.042 * k, 0.05 * k, 0.04 * k],
            [f.ankleY * 1.25, 0.034 * k, 0.034 * k, 0.034 * k],
          ],
          foot,
          { slot: "dark", seg: 8, x, capStart: true },
        );
      }
      if (wear.feet === "claws") {
        b.ball([x, 0.045 * k, 0.02 * k], [0.06 * k, 0.05 * k, 0.09 * k], foot, {
          slot: "skin",
          tile: surfaceTile(f),
          density: 2 / s,
        });
        for (const c of [-1, 0, 1]) {
          b.tube(
            [
              { p: [x + c * 0.034 * k, 0.05 * k, 0.07 * k], r: 0.026 * k },
              { p: [x + c * 0.045 * k, 0.045 * k, 0.13 * k], r: 0.018 * k },
              { p: [x + c * 0.05 * k, 0.008 * k, 0.17 * k], r: 0.003 * k },
            ],
            foot,
            { slot: "bone", seg: 5, up: [0, 1, 0] },
          );
        }
      }
    }
  });

  b.part(`shoulders.${wear.shoulders}`, () => {
    for (const side of sides) {
      const x = side === "R" ? -1 : 1;
      const c: V3 = [x * (f.shoulderX + 0.012 * s), f.shoulderY + 0.012 * s, 0];
      const skin: Skin = [j(`arm${side}`), j("chest"), 0.35];
      const k = f.limb;
      if (wear.shoulders === "plates") {
        for (let i = 0; i < 3; i++) {
          b.ball(
            [c[0] + x * i * 0.02 * k, c[1] - i * 0.05 * k, 0],
            [(0.1 - i * 0.006) * k, (0.07 - i * 0.006) * k, (0.112 - i * 0.008) * k],
            skin,
            {
              slot: i === 1 ? "metal2" : "metal",
              tile: "steel",
              density: 5,
            },
          );
        }
      }
      if (wear.shoulders === "fur") {
        b.ball([c[0] - x * 0.03 * s, c[1] + 0.015 * s, -0.01 * s], [0.14 * k, 0.075 * k, 0.15 * k], [j("chest")], {
          slot: "hair",
          tile: "fur",
          density: 6 / s,
          seg: 9,
        });
      }
      if (wear.shoulders === "leaves") {
        // A crown of moss and leaves: a few clumps with ragged edges.
        const clumps: V3[] = [
          [0, 0.05, 0],
          [0.09, 0.0, 0.07],
          [0.08, 0.02, -0.08],
          [-0.04, 0.09, 0.05],
          [-0.03, 0.08, -0.07],
        ];
        clumps.forEach(([dx, dy, dz], i) => {
          const at: V3 = [c[0] + x * dx * k, c[1] + dy * k, dz * k];
          const r = (0.085 + 0.02 * Math.sin(i * 2.3)) * k;
          b.ball(at, [r * 1.15, r * 0.8, r * 1.15], skin, { slot: "hair", tile: "feathers", density: 5 / s, seg: 7 });
          const n = b.lod === 0 ? 16 : 8;
          b.tufts(
            Array.from({ length: n }, (_, q) => {
              const w = q * 2.4 + i;
              const up = 1 - ((q + 0.5) / n) * 1.5;
              const flat = Math.sqrt(Math.max(0, 1 - up * up));
              const d: V3 = [Math.cos(w) * flat, up, Math.sin(w) * flat];
              return {
                p: [at[0] + d[0] * r, at[1] + d[1] * r * 0.7, at[2] + d[2] * r] as V3,
                to: [at[0] + d[0] * r * 1.75, at[1] + (d[1] * 1.15 - 0.45) * r, at[2] + d[2] * r * 1.75] as V3,
                r: r * 0.36,
              };
            }),
            skin,
            { slot: i % 2 ? "cloth2" : "hair", tile: "feathers", density: 5 / s },
          );
        });
      }
      if (wear.shoulders === "moss") {
        const more = { size: s, threads: 16 };
        buildMoss(b, [c[0], c[1] + 0.02 * k, 0], [0.115 * k, 0.06 * k, 0.12 * k], skin, { ...more, long: 0.17 * k });
        const neck: V3 = [c[0] * 0.55, c[1] + 0.055 * k, -0.04 * k];
        buildMoss(b, neck, [0.1 * k, 0.05 * k, 0.095 * k], [j("chest")], { ...more, long: 0.12 * k, pale: true });
        const fore = armPath(f, j, side, [], 1)[5] as { p: V3; skin: Skin };
        const at: V3 = [fore.p[0] + x * 0.03 * k, fore.p[1], fore.p[2] - 0.02 * k];
        buildMoss(b, at, [0.05 * k, 0.075 * k, 0.06 * k], fore.skin, { ...more, long: 0.14 * k, threads: 9 });
      }
      if (wear.shoulders === "stones") {
        for (const [dx, dy, dz, r, seed] of [
          [0, 0.02, 0, 0.14, 1],
          [0.08, 0.04, 0.07, 0.09, 2],
          [0.06, 0.06, -0.08, 0.085, 3],
          [-0.06, 0.1, 0.01, 0.08, 4],
          [0.02, 0.13, 0.03, 0.06, 5],
        ] as const) {
          b.rock([c[0] + x * dx * k, c[1] + dy * k, dz * k], [r * k, r * 0.85 * k, r * 0.95 * k], seed + x * 7, skin, {
            slot: "skin",
            tile: "stone",
            density: 1.2 / s,
          });
        }
        // Moss has found the ledges long ago.
        const ledge = { size: s, threads: 10, long: 0.07 * k };
        buildMoss(b, [c[0] + x * 0.03 * k, c[1] + 0.13 * k, 0.03 * k], [0.085 * k, 0.035 * k, 0.09 * k], skin, ledge);
        buildMoss(b, [c[0] * 0.45, c[1] + 0.02 * k, -0.07 * k], [0.09 * k, 0.04 * k, 0.07 * k], [j("chest")], ledge);
      }
    }
  });
}

function gear(b: MeshBuilder, f: HumanFrame, wear: HumanOutfit, j: J): void {
  const { s } = f;
  const chest: Skin = [j("chest")];
  const depth = 0.13 * s * lerp(1, Math.sqrt(f.build.bulk), 0.8) + f.build.hunch * 0.1 * s;
  b.part(`cloak.${wear.cloak}`, () => {
    if (wear.cloak === "none") return;
    const pelt = wear.cloak === "pelt";
    const torn = wear.cloak === "torn-cape";
    const long = wear.cloak === "long-cape" ? 0.94 : wear.cloak === "cape" ? 0.72 : torn ? 0.8 : 0.5;
    const rows = 7;
    const cols = b.lod === 0 ? 9 : b.lod === 1 ? 7 : 5;
    const top = f.shoulderY + 0.055 * s;
    const bottom = lerp(top, 0.02 * s, long);
    b.sheet(
      Array.from({ length: rows }, (_, i) => {
        const t = i / (rows - 1);
        const y = lerp(top, bottom, t);
        const wide = lerp(f.shoulderX * 1.02, f.shoulderX * (pelt ? 1.05 : 1.45), t ** 0.8);
        const wrap = lerp(1.15, 0.62, Math.min(1, t * 1.8));
        const sway: Skin =
          t < 0.12
            ? chest
            : t < 0.55
              ? [j("cloak"), j("chest"), 0.35 * (1 - t)]
              : [j("cloak"), j("cloak2"), (t - 0.4) / 0.7];
        return {
          points: Array.from({ length: cols }, (_, c) => {
            const a = lerp(-1, 1, c / (cols - 1)) * wrap * 1.25;
            const fold = 0.018 * s * Math.sin(c * 2.6 + i * 0.4) * t;
            const rag = torn && i === rows - 1 ? 0.12 * s * Math.abs(Math.sin(c * 3.7)) : 0;
            return [
              Math.sin(a) * wide * 1.08,
              y + rag - (i === 0 ? Math.abs(Math.sin(a)) * 0.03 * s : 0),
              -Math.cos(a) * (depth + 0.03 * s + 0.09 * s * t) - fold,
            ] as V3;
          }),
          skin: sway,
        };
      }),
      pelt
        ? { slot: "hair", tile: "fur", density: 6 / s }
        : { slot: torn ? "cloth2" : "cloth", tile: "weave", density: 5 },
    );
    if (!pelt) {
      b.column(
        [
          [f.shoulderY - 0.01 * s, f.shoulderX * 0.98, 0.115 * s, depth + 0.035 * s],
          [f.shoulderY + 0.05 * s, f.shoulderX * 0.72, 0.1 * s, depth * 0.95],
          [f.neckY + 0.02 * s, 0.1 * s, 0.085 * s, 0.1 * s],
        ],
        chest,
        { slot: torn ? "cloth2" : "cloth", tile: "weave", density: 5, seg: 12 },
      );
    }
  });
  b.part(`back.${wear.back}`, () => {
    const back = -(depth + 0.05 * s);
    if (wear.back === "quiver") {
      b.at(place([-0.05 * s, f.chestY + 0.12 * s, back - 0.02 * s], [0.1, 0, -0.45]), () => {
        b.tube(
          [
            { p: [0, -0.26 * s, 0], r: 0.042 * s },
            { p: [0, 0.24 * s, 0], r: 0.056 * s },
          ],
          chest,
          { slot: "leather", tile: "leather", density: 6, seg: 8, capStart: true },
        );
        b.detail(1, () => {
          for (let i = 0; i < 5; i++) {
            const x = Math.cos(i * 1.3) * 0.028 * s;
            const z = Math.sin(i * 1.3) * 0.028 * s;
            b.box([x, 0.31 * s, z], [0.022 * s, 0.09 * s, 0.005 * s], chest, { slot: "cloth2", rot: [0, i, 0] });
          }
        });
      });
    }
    if (wear.back === "backpack") {
      b.box([0, f.chestY + 0.02 * s, back - 0.07 * s], [0.3 * s, 0.4 * s, 0.18 * s], chest, {
        slot: "cloth2",
        tile: "weave",
        density: 6,
        taper: 0.82,
      });
      b.tube(
        [
          { p: [-0.2 * s, f.chestY + 0.26 * s, back - 0.06 * s], r: 0.06 * s },
          { p: [0.2 * s, f.chestY + 0.26 * s, back - 0.06 * s], r: 0.06 * s },
        ],
        chest,
        { slot: "trim", tile: "weave", density: 6, seg: 8, capStart: true, capEnd: true },
      );
      b.detail(1, () =>
        b.tube(
          [
            { p: [0.13 * s, f.chestY + 0.1 * s, back - 0.12 * s], r: 0.007 * s },
            { p: [0.15 * s, f.chestY + 0.85 * s, back - 0.16 * s], r: 0.003 * s },
          ],
          chest,
          { slot: "metal", seg: 4 },
        ),
      );
    }
    if (wear.back === "banner") {
      const pole = back - 0.02 * s;
      b.tube(
        [
          { p: [0, f.chestY - 0.1 * s, pole], r: 0.014 * s },
          { p: [0, f.shoulderY + 1.45 * s, pole - 0.12 * s], r: 0.012 * s },
        ],
        chest,
        { slot: "wood", tile: "wood", seg: 5 },
      );
      b.sheet(
        [0, 1, 2, 3, 4].map((i) => ({
          points: [0, 1, 2, 3].map(
            (c) =>
              [
                (i % 2 ? 0.02 : -0.01) * c * s,
                f.shoulderY + (1.42 - i * 0.16 - (i === 4 ? 0.08 * (c % 2) : 0)) * s,
                pole - (0.12 + c * 0.17) * s,
              ] as V3,
          ),
          skin: chest,
        })),
        { slot: "trim", tile: "embroidery", density: 3 },
      );
    }
  });
  b.part(`tail.${wear.tail}`, () => {
    if (wear.tail === "none") return;
    const imp = wear.tail === "imp";
    const k = s;
    b.tube(
      [
        { p: [0, f.hipY, -0.09 * k], r: 0.03 * k, skin: [j("hips")] },
        { p: [0, f.hipY - 0.12 * k, -0.28 * k], r: (imp ? 0.022 : 0.06) * k, skin: [j("hips"), j("cloak2"), 0.4] },
        { p: [0, f.hipY - 0.16 * k, -0.5 * k], r: (imp ? 0.018 : 0.085) * k, skin: [j("hips"), j("cloak2"), 0.8] },
        { p: [0.05 * k, f.hipY + 0.02 * k, -0.68 * k], r: (imp ? 0.013 : 0.06) * k, skin: [j("cloak2")] },
        { p: [0.1 * k, f.hipY + 0.14 * k, -0.7 * k], r: 0.004 * k, skin: [j("cloak2")] },
      ],
      [j("hips")],
      { slot: imp ? "skin" : "hair", tile: imp ? "skin" : "fur", density: 6 / s, seg: 6 },
    );
    if (imp)
      b.ball([0.1 * k, f.hipY + 0.17 * k, -0.7 * k], [0.05 * k, 0.07 * k, 0.03 * k], [j("cloak2")], {
        slot: "hair",
        tile: "fur",
        density: 8 / s,
        seg: 6,
      });
  });
}
