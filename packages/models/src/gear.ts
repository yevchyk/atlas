import type { HumanOutfit } from "./human";
import { type LoftOptions, type MeshBuilder, place, type Skin, type V3 } from "./mesh";

/**
 * Weapons and shields. They are built in the frame of the hand that holds them: +Z runs along the grip,
 * +Y points back up the forearm, sizes are in metres for an adult (the frame is scaled for others).
 */

const steel: LoftOptions = { slot: "metal", tile: "steel", density: 5 };
const brass: LoftOptions = { slot: "metal2", tile: "steel", density: 5 };
const wood: LoftOptions = { slot: "wood", tile: "wood", density: 4 };
const wrap: LoftOptions = { slot: "leather", tile: "leather", density: 9 };

function shaft(b: MeshBuilder, skin: Skin, from: number, to: number, r: number, o: LoftOptions = wood): void {
  b.tube(
    [
      { p: [0, 0, from], r },
      { p: [0, 0, (from + to) / 2], r: r * 1.05 },
      { p: [0, 0, to], r: r * 0.9 },
    ],
    skin,
    { seg: 6, capStart: true, capEnd: true, ...o, up: [0, 1, 0] },
  );
}

/** A flat blade in the plane of the swing (YZ), from a list of [z, y-of-edge, y-of-back]. */
function blade(
  b: MeshBuilder,
  skin: Skin,
  rows: ReadonlyArray<readonly [number, number, number]>,
  thick: number,
): void {
  // The plate is cut in its own XY plane; turn it so X runs along the grip.
  b.at(place([0, 0, 0], [0, -Math.PI / 2, 0]), () => {
    // Long curved shapes are cut into quads, or a fan would spill over a curve.
    for (let i = 0; i + 1 < rows.length; i++) {
      const p = rows[i] as readonly [number, number, number];
      const q = rows[i + 1] as readonly [number, number, number];
      b.plate(
        [
          [p[0], p[2]],
          [q[0], q[2]],
          [q[0], q[1]],
          [p[0], p[1]],
        ],
        thick,
        skin,
        { ...steel, edge: 0.35 },
      );
    }
  });
}

const hilt = (b: MeshBuilder, skin: Skin, guard: number, length = 0.15) => {
  shaft(b, skin, -length * 0.6, length * 0.45, 0.018, wrap);
  b.ball([0, 0, -length * 0.68], [0.028, 0.028, 0.028], skin, { ...brass, seg: 6 });
  b.box([0, 0, length * 0.5], [0.03, guard, 0.028], skin, { ...brass });
};

export function buildMainWeapon(b: MeshBuilder, main: HumanOutfit["main"], skin: Skin): void {
  b.part(`main.${main}`, () => {
    switch (main) {
      case "sabre":
        hilt(b, skin, 0.15);
        b.detail(1, () =>
          b.tube(
            [
              { p: [0, -0.07, 0.07], r: 0.009 },
              { p: [0, -0.095, 0], r: 0.009 },
              { p: [0, -0.04, -0.1], r: 0.007 },
            ],
            skin,
            { ...brass, seg: 4, up: [1, 0, 0] },
          ),
        );
        blade(
          b,
          skin,
          [
            [0.08, -0.026, 0.024],
            [0.3, -0.03, 0.022],
            [0.52, -0.012, 0.042],
            [0.72, 0.028, 0.08],
            [0.88, 0.09, 0.124],
            [0.97, 0.146, 0.15],
          ],
          0.018,
        );
        break;
      case "sword":
      case "greatsword": {
        const k = main === "sword" ? 1 : 1.55;
        hilt(b, skin, 0.2 * (k > 1 ? 1.3 : 1), 0.15 * (k > 1 ? 2.1 : 1));
        const z0 = k > 1 ? 0.16 : 0.08;
        blade(
          b,
          skin,
          [
            [z0, -0.034 * k, 0.034 * k],
            [z0 + 0.42 * k, -0.031 * k, 0.031 * k],
            [z0 + 0.74 * k, -0.026 * k, 0.026 * k],
            [z0 + 0.88 * k, -0.002, 0.002],
          ],
          0.024,
        );
        break;
      }
      case "axe":
      case "great-axe": {
        const big = main === "great-axe";
        const k = big ? 1.6 : 1;
        shaft(b, skin, big ? -0.42 : -0.16, big ? 1.0 : 0.62, big ? 0.023 : 0.018);
        const z = big ? 0.86 : 0.52;
        blade(
          b,
          skin,
          [
            [z - 0.05 * k, -0.02, 0.03],
            [z - 0.02 * k, -0.02, 0.03],
          ],
          0.05,
        );
        b.at(place([0, 0, z], [0, -Math.PI / 2, 0]), () => {
          b.plate(
            [
              [-0.035 * k, 0.02],
              [0.035 * k, 0.02],
              [0.045 * k, -0.06 * k],
              [0.1 * k, -0.15 * k],
              [0.02 * k, -0.18 * k],
              [-0.09 * k, -0.165 * k],
              [-0.04 * k, -0.06 * k],
            ],
            0.035,
            skin,
            { ...steel, edge: 0.3 },
          );
        });
        b.ball([0, 0.04, z], [0.022 * k, 0.045 * k, 0.03 * k], skin, { ...steel, seg: 6 });
        break;
      }
      case "mace":
        shaft(b, skin, -0.16, 0.46, 0.018);
        b.ball([0, 0, 0.53], [0.07, 0.07, 0.075], skin, { ...brass, seg: 8 });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          b.box([Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.53], [0.05, 0.016, 0.12], skin, {
            ...brass,
            rot: [0, 0, a],
          });
        }
        break;
      case "club":
        b.tube(
          [
            { p: [0, 0, -0.2], r: 0.03 },
            { p: [0, 0.01, 0.2], r: 0.038 },
            { p: [0.01, -0.01, 0.62], r: 0.07 },
            { p: [0, 0.01, 0.95], r: 0.1 },
            { p: [0, 0, 1.12], r: 0.06 },
          ],
          skin,
          { ...wood, tile: "bark", seg: 7, capStart: true, capEnd: true, up: [0, 1, 0] },
        );
        b.detail(1, () => {
          for (let i = 0; i < 7; i++) {
            const a = i * 2.4;
            const z = 0.62 + i * 0.06;
            b.tube(
              [
                { p: [Math.cos(a) * 0.07, Math.sin(a) * 0.07, z], r: 0.018 },
                { p: [Math.cos(a) * 0.16, Math.sin(a) * 0.16, z + 0.02], r: 0.002 },
              ],
              skin,
              { ...steel, seg: 4 },
            );
          }
        });
        break;
      case "spear":
      case "lance": {
        const long = main === "lance";
        const tip = long ? 2.35 : 1.35;
        shaft(b, skin, long ? -0.75 : -0.85, tip, long ? 0.024 : 0.019);
        blade(
          b,
          skin,
          [
            [tip - 0.02, -0.016, 0.016],
            [tip + 0.08, -0.048, 0.048],
            [tip + 0.32, -0.002, 0.002],
          ],
          0.03,
        );
        if (long) {
          b.sheet(
            [0, 1, 2, 3].map((i) => ({
              points: [0, 1, 2].map(
                (c) => [0.012 * (c % 2), -0.02 - c * 0.17 * (1 - i * 0.14), tip - 0.12 - i * 0.12 + c * 0.02] as V3,
              ),
              skin,
            })),
            { slot: "trim", tile: "weave", density: 5 },
          );
        } else {
          b.ball([0, 0, tip - 0.05], [0.035, 0.035, 0.05], skin, { slot: "trim", tile: "hair", density: 9, seg: 6 });
        }
        break;
      }
      case "pitchfork":
        shaft(b, skin, -0.8, 1.05, 0.019);
        for (const y of [-0.09, 0, 0.09]) {
          b.tube(
            [
              { p: [0, y * 0.2, 1.02], r: 0.013 },
              { p: [0, y, 1.14], r: 0.013 },
              { p: [0, y * 1.05, 1.45], r: 0.003 },
            ],
            skin,
            { ...steel, seg: 5, up: [1, 0, 0] },
          );
        }
        break;
      case "bow":
        // Held in the left hand: the limbs run along the grip, the belly faces the string.
        b.tube(
          [
            { p: [0, 0.2, -0.78], r: 0.007 },
            { p: [0, 0.1, -0.68], r: 0.012 },
            { p: [0, -0.02, -0.4], r: [0.014, 0.02] },
            { p: [0, 0, 0], r: [0.02, 0.026] },
            { p: [0, -0.02, 0.4], r: [0.014, 0.02] },
            { p: [0, 0.1, 0.68], r: 0.012 },
            { p: [0, 0.2, 0.78], r: 0.007 },
          ],
          skin,
          { ...wood, seg: 6, up: [0, 1, 0] },
        );
        b.detail(1, () =>
          b.tube(
            [
              { p: [0, 0.19, -0.76], r: 0.0035 },
              { p: [0, 0.19, 0.76], r: 0.0035 },
            ],
            skin,
            { slot: "bone", seg: 3, up: [0, 1, 0] },
          ),
        );
        break;
      case "musket":
      case "rifle": {
        const old = main === "musket";
        const muzzle = old ? 1.05 : 0.86;
        b.tube(
          [
            { p: [0, 0.035, -0.36], r: [0.022, 0.065] },
            { p: [0, 0.02, -0.12], r: [0.021, 0.036] },
            { p: [0, -0.01, 0.08], r: [0.022, 0.034] },
            { p: [0, -0.03, old ? 0.72 : 0.42], r: [0.02, 0.024] },
          ],
          skin,
          { ...wood, seg: 6, capStart: true, capEnd: true, up: [0, 1, 0] },
        );
        b.tube(
          [
            { p: [0, -0.052, 0.02], r: 0.017 },
            { p: [0, -0.052, muzzle], r: old ? 0.016 : 0.012 },
          ],
          skin,
          { slot: old ? "metal" : "dark", tile: "steel", density: 5, seg: 6, capEnd: true, up: [0, 1, 0] },
        );
        if (old) {
          b.box([0.022, -0.04, 0.03], [0.02, 0.06, 0.11], skin, brass);
          for (const z of [0.35, 0.65]) b.box([0, -0.04, z], [0.05, 0.05, 0.025], skin, brass);
        } else {
          b.box([0, 0.055, 0.14], [0.03, 0.12, 0.06], skin, { slot: "dark", rot: [0.25, 0, 0] });
          b.tube(
            [
              { p: [0, -0.088, -0.02], r: 0.014 },
              { p: [0, -0.088, 0.17], r: 0.018 },
            ],
            skin,
            { slot: "dark", seg: 7, capEnd: true, capStart: true, up: [0, 1, 0] },
          );
        }
        break;
      }
      case "staff":
        b.tube(
          [
            { p: [0, 0, -0.95], r: 0.02 },
            { p: [0.02, 0.01, -0.3], r: 0.022 },
            { p: [-0.01, -0.01, 0.4], r: 0.024 },
            { p: [0.0, 0.02, 0.78], r: 0.03 },
            { p: [0.0, 0.13, 0.95], r: 0.026 },
            { p: [0.0, 0.12, 1.13], r: 0.02 },
            { p: [0.0, 0.0, 1.16], r: 0.008 },
          ],
          skin,
          { ...wood, tile: "bark", seg: 6, capStart: true, up: [0, 1, 0] },
        );
        b.ball([0, 0.035, 1.0], 0.062, skin, { slot: "glow", seg: 7 });
        break;
      case "sickle":
        shaft(b, skin, -0.1, 0.14, 0.018, wrap);
        blade(
          b,
          skin,
          [
            [0.13, -0.02, 0.015],
            [0.27, -0.06, -0.015],
            [0.4, -0.17, -0.09],
            [0.4, -0.3, -0.21],
            [0.32, -0.39, -0.35],
          ],
          0.014,
        );
        break;
      case "claws":
        for (const x of [-0.03, 0, 0.03]) {
          b.tube(
            [
              { p: [x, -0.05, 0.02], r: 0.013 },
              { p: [x * 1.2, -0.12, 0.05], r: 0.011 },
              { p: [x * 1.3, -0.2, 0.02], r: 0.002 },
            ],
            skin,
            { slot: "bone", seg: 5 },
          );
        }
        break;
      default:
        break;
    }
  });
}

export function buildOffHand(b: MeshBuilder, off: HumanOutfit["off"], skin: Skin, out: 1 | -1): void {
  b.part(`off.${off}`, () => {
    /** Shields hang on the outside of the forearm, facing away from the body. */
    const shield = (y: number, build: () => void) =>
      b.at(place([out * 0.07, y, 0.02], [0, (out * Math.PI) / 2, 0]), build);
    const disc = (r: number, bulge: number, slot: LoftOptions) => {
      b.loft(
        [
          [r, 0],
          [r * 0.8, bulge * 0.55],
          [r * 0.45, bulge * 0.9],
          [0.001, bulge],
        ].map(([radius, z]) => ({
          c: [0, 0, z as number] as V3,
          u: [radius as number, 0, 0] as V3,
          v: [0, radius as number, 0] as V3,
          skin,
        })),
        { ...slot, seg: 14, capStart: true, keepRings: true },
      );
      b.ball([0, 0, bulge], [r * 0.2, r * 0.2, r * 0.16], skin, { ...brass, seg: 8 });
      b.loft(
        [
          [r * 0.96, 0.012],
          [r * 1.03, 0.012],
          [r * 1.03, -0.012],
          [r * 0.96, -0.012],
        ].map(([radius, z]) => ({
          c: [0, 0, z as number] as V3,
          u: [radius as number, 0, 0] as V3,
          v: [0, radius as number, 0] as V3,
          skin,
        })),
        { ...steel, seg: 14, keepRings: true },
      );
    };
    switch (off) {
      case "round-shield":
        shield(0.08, () => disc(0.34, 0.08, { slot: "trim", tile: "wood", density: 3 }));
        break;
      case "buckler":
        shield(0.02, () => disc(0.19, 0.07, { ...steel }));
        break;
      case "kite-shield":
        shield(0.02, () => {
          // A long drop shape bent around its middle.
          const rows: Array<[number, number]> = [
            [0.44, 0.02],
            [0.42, 0.13],
            [0.34, 0.22],
            [0.18, 0.265],
            [-0.05, 0.24],
            [-0.32, 0.15],
            [-0.6, 0.02],
          ];
          for (const [grow, z, look] of [
            [1.06, -0.012, steel],
            [1, 0, { slot: "cloth", tile: "embroidery", density: 1.9 } as LoftOptions],
          ] as Array<[number, number, LoftOptions]>) {
            b.sheet(
              rows.map(([y, w]) => ({
                points: [-1, -0.5, 0, 0.5, 1].map(
                  (x) => [x * w * grow, y * grow, z + 0.07 * (1 - x * x) - 0.05 * Math.max(0, -y) ** 2] as V3,
                ),
                skin,
              })),
              look,
            );
          }
          b.ball([0, 0.12, 0.08], [0.06, 0.06, 0.04], skin, { ...brass, seg: 8 });
        });
        break;
      case "pistol":
        b.tube(
          [
            { p: [0, 0.05, -0.1], r: [0.018, 0.03] },
            { p: [0, 0.0, -0.02], r: [0.018, 0.022] },
            { p: [0, -0.03, 0.12], r: 0.018 },
          ],
          skin,
          { ...wood, seg: 6, capStart: true, up: [0, 1, 0] },
        );
        b.tube(
          [
            { p: [0, -0.045, 0.0], r: 0.014 },
            { p: [0, -0.045, 0.3], r: 0.014 },
          ],
          skin,
          { ...steel, seg: 6, capEnd: true, up: [0, 1, 0] },
        );
        break;
      case "dagger":
        hilt(b, skin, 0.09, 0.1);
        blade(
          b,
          skin,
          [
            [0.05, -0.02, 0.02],
            [0.22, -0.016, 0.016],
            [0.33, -0.001, 0.001],
          ],
          0.016,
        );
        break;
      case "lantern":
        b.box([0, -0.2, 0], [0.12, 0.16, 0.12], skin, { slot: "glow" });
        b.box([0, -0.11, 0], [0.15, 0.03, 0.15], skin, steel);
        b.box([0, -0.29, 0], [0.15, 0.025, 0.15], skin, steel);
        b.tube(
          [
            { p: [0, -0.1, 0], r: 0.007 },
            { p: [0, -0.03, 0], r: 0.007 },
          ],
          skin,
          { ...steel, seg: 4 },
        );
        break;
      case "orb":
        b.ball([0, -0.16, 0.04], 0.075, skin, { slot: "glow", seg: 9 });
        break;
      default:
        break;
    }
  });
}
