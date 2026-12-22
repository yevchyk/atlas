import type { HumanParts } from "@atlas/shared";
import { type Quaternion, Vector3 } from "three";
import type { BeastFrame, BirdFrame } from "./beast";
import type { HumanFrame, HumanOutfit } from "./human";
import { lerp, type V3 } from "./mesh";
import { axis, type Clip, type Pose } from "./rig";

/**
 * Animations, written as movement of hands and feet: limbs are bent to reach them (see Pose.reach),
 * so one set of clips fits a dwarf, a woman, a rider and a stone giant.
 */

const TAU = Math.PI * 2;
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const ease = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const wave = (t: number, phase = 0) => Math.sin((t + phase) * TAU);

/** What a fighter does with their arms. */
export type Stance = "blade" | "heavy" | "spear" | "lance" | "bow" | "gun" | "staff" | "claw";

export function stanceOf(main: HumanOutfit["main"]): Stance {
  switch (main) {
    case "greatsword":
    case "great-axe":
      return "heavy";
    case "spear":
    case "pitchfork":
      return "spear";
    case "lance":
      return "lance";
    case "bow":
      return "bow";
    case "musket":
    case "rifle":
      return "gun";
    case "staff":
      return "staff";
    case "none":
    case "claws":
      return "claw";
    default:
      return "blade";
  }
}

interface Key {
  t: number;
  /** Right hand and left hand, in shoulder widths/arm lengths from the chest: [right, up, forward]. */
  r: V3;
  l?: V3;
  /** Where the weapon points. */
  dir: V3;
  yaw?: number;
  lean?: number;
}

function keysAt(keys: readonly Key[], t: number) {
  let i = 0;
  while (i + 2 < keys.length && t > (keys[i + 1] as Key).t) i++;
  const a = keys[i] as Key;
  const b = keys[Math.min(i + 1, keys.length - 1)] as Key;
  const k = b.t > a.t ? ease(clamp01((t - a.t) / (b.t - a.t))) : 0;
  const m = (p: V3, q: V3): V3 => [lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)];
  const l = a.l && b.l ? m(a.l, b.l) : (a.l ?? b.l);
  return {
    r: m(a.r, b.r),
    l,
    dir: m(a.dir, b.dir),
    yaw: lerp(a.yaw ?? 0, b.yaw ?? 0, k),
    lean: lerp(a.lean ?? 0, b.lean ?? 0, k),
  };
}

export class HumanMotion {
  readonly stance: Stance;
  private readonly shield: boolean;
  private readonly twoHanded: boolean;

  constructor(
    readonly f: HumanFrame,
    readonly wear: HumanOutfit,
    /** Riding: legs hug the mount, hips stay on the saddle joint. */
    readonly seat: { width: number; drop: number } | null,
  ) {
    this.stance = stanceOf(wear.main);
    this.shield = ["round-shield", "kite-shield", "buckler"].includes(wear.off);
    this.twoHanded =
      this.stance === "heavy" || this.stance === "gun" || (this.stance === "spear" && !this.shield && !seat);
  }

  private n(name: string) {
    return this.f.prefix + name;
  }

  /** A hand target given relative to the chest, in arm lengths. */
  private spot(pose: Pose, p: V3): Vector3 {
    const chest = pose.at(this.n("chest"));
    const reach = this.f.upperArm + this.f.foreArm;
    const up = this.f.shoulderY - this.f.chestY;
    return V(-p[0] * reach, up + p[1] * reach, p[2] * reach)
      .applyQuaternion(chest.q)
      .add(chest.p);
  }

  private hand(pose: Pose, side: "R" | "L", p: V3, dir: V3 | null): void {
    const x = side === "R" ? 1 : -1;
    const chest = pose.at(this.n("chest")).q;
    const out = V(-x * 0.75, -0.55, -0.6).applyQuaternion(chest);
    pose.reach(
      [this.n(`arm${side}`), this.n(`elbow${side}`), this.n(`hand${side}`)],
      this.spot(pose, p),
      out,
      [0, 0, -1],
    );
    if (dir) {
      const d = V(-dir[0], dir[1], dir[2]).applyQuaternion(chest).normalize();
      const elbow = pose.at(this.n(`elbow${side}`));
      const hand = pose.at(this.n(`hand${side}`));
      pose.aim(this.n(`hand${side}`), [0, 0, 1], d, [0, 1, 0], elbow.p.sub(hand.p));
    }
  }

  /** The left hand takes the shaft some way along the weapon held by the right one. */
  private support(pose: Pose, along: number): void {
    const hand = pose.at(this.n("handR"));
    const grip = hand.p.clone().add(V(0, -0.045 * this.f.limb, 0).applyQuaternion(hand.q));
    const at = grip.add(V(0, 0, along * this.f.s).applyQuaternion(hand.q));
    const chest = pose.at(this.n("chest")).q;
    pose.reach(
      [this.n("armL"), this.n("elbowL"), this.n("handL")],
      at.add(V(0, 0.04 * this.f.limb, 0).applyQuaternion(hand.q)),
      V(0.6, -0.8, -0.3).applyQuaternion(chest),
      [0, 0, -1],
    );
    const elbow = pose.at(this.n("elbowL")).p;
    const self = pose.at(this.n("handL")).p;
    pose.aim(this.n("handL"), [0, 0, 1], V(0, 0, 1).applyQuaternion(hand.q), [0, 1, 0], elbow.sub(self));
  }

  private foot(pose: Pose, side: "R" | "L", x: number, y: number, z: number, pitch = 0): void {
    const { f } = this;
    const sx = side === "R" ? -1 : 1;
    const o = f.origin;
    const target = V(o[0] + sx * f.hipX * 1.1 + x, o[1] + f.ankleY + y, o[2] + z);
    pose.reach(
      [this.n(`leg${side}`), this.n(`knee${side}`), this.n(`foot${side}`)],
      target,
      V(sx * 0.18, 0, 1),
      [0, 0, 1],
    );
    pose.setWorldTurn(this.n(`foot${side}`), axis(1, 0, 0, pitch).multiply(axis(0, 1, 0, sx * 0.14)));
  }

  private sit(pose: Pose, bounce: number): void {
    const { f, seat } = this;
    if (!seat) return;
    pose.shift(this.n("hips"), 0, bounce, 0);
    const hips = pose.at(this.n("hips"));
    for (const side of ["R", "L"] as const) {
      const sx = side === "R" ? -1 : 1;
      const target = V(sx * (seat.width + 0.05 * f.s), -f.hipY * 0.72 * seat.drop, 0.12 * f.s)
        .applyQuaternion(hips.q)
        .add(hips.p);
      pose.reach(
        [this.n(`leg${side}`), this.n(`knee${side}`), this.n(`foot${side}`)],
        target,
        V(sx * 0.55, 0.2, 1).applyQuaternion(hips.q),
        [0, 0, 1],
      );
      pose.setWorldTurn(
        this.n(`foot${side}`),
        hips.q
          .clone()
          .multiply(axis(0, 1, 0, sx * 0.25))
          .multiply(axis(1, 0, 0, -0.15)),
      );
    }
  }

  private cloth(pose: Pose, wind: number, t: number): void {
    // Cloaks, braids and coat tails lag behind the body.
    pose.turn(this.n("cloak"), wind + 0.05 * wave(t * 1, 0.2) * (0.4 + wind), 0, 0.05 * wave(t, 0.6));
    pose.turn(this.n("cloak2"), wind * 0.8 + 0.1 * wave(t, 0.45) * (0.3 + wind), 0, 0.05 * wave(t, 0.8));
  }

  /** Arms at rest for the weapon in hand. `swing` moves them with the step. */
  private carry(pose: Pose, swing: number, ready: number): void {
    const { stance, shield } = this;
    if (stance === "blade") {
      this.hand(pose, "R", [0.5, -0.74 + 0.2 * ready, 0.3 + swing * 0.12], [0.4, 0.4 + 0.3 * ready, 0.8]);
    } else if (stance === "heavy") {
      this.hand(pose, "R", [0.3, -0.52, 0.34 + swing * 0.03], [0.42, 0.88, -0.2]);
      this.support(pose, -0.2);
      return;
    } else if (stance === "spear") {
      if (shield || this.seat)
        this.hand(pose, "R", [0.52, -0.5, 0.34 + swing * 0.05], [0.02, 1, lerp(0.02, 0.5, ready)]);
      else {
        this.hand(pose, "R", [0.34, -0.56, 0.1 + swing * 0.04], [-0.3, 0.8, 0.5]);
        this.support(pose, 0.4);
        return;
      }
    } else if (stance === "lance") {
      this.hand(pose, "R", [0.52, -0.5, 0.3 + swing * 0.03], [0.05, 1, 0.16]);
    } else if (stance === "bow") {
      this.hand(pose, "R", [0.42, -0.78, 0.12 - swing * 0.2], null);
      this.hand(pose, "L", [-0.44, -0.66, 0.36 + swing * 0.12], [0.2, 0.75, 0.62]);
      return;
    } else if (stance === "gun") {
      this.hand(pose, "R", [0.16, -0.62, 0.34], [-0.62, 0.72, 0.3]);
      this.support(pose, 0.34);
      return;
    } else if (stance === "staff") {
      this.hand(pose, "R", [0.55, -0.42, 0.42 + swing * 0.05], [0.0, 1, 0.08]);
    } else {
      this.hand(pose, "R", [0.5, -0.62, 0.32 + swing * 0.25], null);
      this.hand(pose, "L", [-0.5, -0.62, 0.32 - swing * 0.25], null);
      return;
    }
    if (shield) this.hand(pose, "L", [-0.32, -0.42, 0.46], [0, 0.75, 0.65]);
    else if (this.seat) this.hand(pose, "L", [-0.14, -0.62, 0.46], [0, 0.3, 1]);
    else if (this.wear.off === "none") this.hand(pose, "L", [-0.46, -0.8, 0.1 - swing * 0.32], null);
    else this.hand(pose, "L", [-0.44, -0.55, 0.4 - swing * 0.06], [0.1, 0.35, 0.9]);
  }

  private trunk(pose: Pose, lean: number, yaw: number, roll = 0): void {
    const hunch = this.f.build.hunch;
    pose.turn(this.n("spine"), lean * 0.5 + hunch * 0.35, yaw * 0.5, roll * 0.5);
    pose.turn(this.n("chest"), lean * 0.5 + hunch * 0.35, yaw * 0.5, roll * 0.5);
    pose.turn(this.n("head"), -lean * 0.7 - hunch * 0.6, -yaw * 0.7, -roll * 0.6);
  }

  idle(t: number, pose: Pose): void {
    const { s } = this.f;
    const breath = wave(t);
    if (this.seat) this.sit(pose, 0);
    else pose.shift(this.n("hips"), 0.012 * s * wave(t, 0.1), (-0.018 + 0.004 * breath) * s, 0);
    this.trunk(pose, 0.03 + 0.018 * breath, 0.05 * wave(t, 0.3));
    pose.turn(this.n("head"), 0, 0.16 * wave(t, 0.15) * Math.abs(wave(t * 0.5)), 0);
    if (!this.seat) {
      this.foot(pose, "R", -0.05 * s, 0, -0.07 * s);
      this.foot(pose, "L", 0.05 * s, 0, 0.09 * s);
    }
    this.carry(pose, 0.05 * breath, 0);
    this.cloth(pose, 0.02, t);
  }

  gait(t: number, pose: Pose, run: number): void {
    const { s, build } = this.f;
    const step = this.stride(run);
    if (this.seat) {
      this.sit(pose, 0.035 * s * run * Math.abs(wave(t)));
      this.trunk(pose, 0.08 + 0.18 * run + 0.05 * run * wave(t, 0.1), 0);
      this.carry(pose, 0.3 * wave(t), 0.2);
      this.cloth(pose, 0.15 + 0.75 * run, t);
      return;
    }
    const duty = lerp(0.6, 0.36, run);
    const lift = lerp(0.1, 0.26, run) * s * build.legs;
    pose.shift(
      this.n("hips"),
      0.02 * s * wave(t) * (1 - run),
      (lerp(-0.03, -0.075, run) + lerp(0.018, 0.045, run) * Math.cos(t * TAU * 2)) * s,
      0,
    );
    pose.turn(this.n("hips"), 0, 0.12 * wave(t, 0.25), 0.03 * wave(t));
    this.trunk(pose, lerp(0.06, 0.24, run), -0.2 * wave(t, 0.25) * lerp(0.7, 1.2, run));
    for (const [side, phase] of [
      ["R", 0],
      ["L", 0.5],
    ] as const) {
      const p = (t + phase) % 1;
      if (p < duty)
        this.foot(pose, side, 0, 0, step / 2 - (step * p) / duty, p > duty * 0.75 ? 0.35 * (p / duty - 0.75) * 4 : 0);
      else {
        const q = (p - duty) / (1 - duty);
        this.foot(
          pose,
          side,
          0,
          lift * Math.sin(q * Math.PI),
          -step / 2 + step * ease(q),
          lerp(0.9, -0.3, q) * lerp(0.6, 1, run),
        );
      }
    }
    this.carry(pose, wave(t, 0.25) * lerp(0.7, 1.2, run), run * 0.4);
    this.cloth(pose, lerp(0.1, 0.6, run), t * 2);
  }

  /** How far one foot travels on the ground during its step, and the whole cycle. */
  private stride(run: number): number {
    return lerp(0.62, 0.82, run) * this.f.s * this.f.build.legs;
  }
  distance(run: number): number {
    return this.stride(run) / lerp(0.6, 0.36, run);
  }

  private strike(pose: Pose, t: number, keys: readonly Key[], step: number): void {
    const { s } = this.f;
    const k = keysAt(keys, t);
    const lunge = Math.sin(clamp01(t * 1.4) * Math.PI) * step;
    if (this.seat) this.sit(pose, 0);
    else pose.shift(this.n("hips"), 0, (-0.05 - 0.05 * lunge) * s, 0.16 * lunge * s);
    this.trunk(pose, k.lean, k.yaw);
    if (!this.seat) {
      this.foot(pose, "R", -0.07 * s, 0, (-0.2 + 0.05 * lunge) * s, 0.3 * lunge);
      this.foot(pose, "L", 0.05 * s, 0.05 * Math.sin(clamp01(t * 2.2) * Math.PI) * s, (0.16 + 0.24 * lunge) * s);
    }
    this.hand(pose, "R", k.r, this.stance === "claw" ? null : k.dir);
    if (this.twoHanded) this.support(pose, this.stance === "heavy" ? -0.2 : 0.42);
    else if (k.l)
      this.hand(pose, "L", k.l, this.shield ? [0, 0.75, 0.65] : this.stance === "claw" ? null : [0, 0.4, 0.9]);
    else if (this.shield) this.hand(pose, "L", [-0.24, -0.32, 0.5], [0, 0.8, 0.6]);
    else this.hand(pose, "L", [-0.42, -0.62, 0.3], null);
    this.cloth(pose, 0.1 + 0.15 * lunge, t);
  }

  attack(t: number, pose: Pose, second: boolean): void {
    const { stance } = this;
    if (stance === "spear" || stance === "lance") {
      const low = stance === "lance" || second;
      const back: Key = {
        t: 0,
        r: [0.5, low ? -0.5 : -0.02, 0.05],
        dir: [-0.05, low ? 0.06 : -0.05, 1],
        yaw: -0.45,
        lean: 0.05,
      };
      this.strike(
        pose,
        t,
        [
          back,
          { ...back, t: 0.28, r: [0.55, low ? -0.45 : 0.08, -0.2], yaw: -0.7 },
          {
            ...back,
            t: 0.46,
            r: [0.18, low ? -0.3 : -0.08, 0.9],
            dir: [-0.08, low ? 0 : -0.12, 1],
            yaw: 0.45,
            lean: 0.28,
          },
          {
            ...back,
            t: 0.6,
            r: [0.2, low ? -0.3 : -0.08, 0.82],
            dir: [-0.08, low ? 0 : -0.12, 1],
            yaw: 0.4,
            lean: 0.24,
          },
          { ...back, t: 1 },
        ],
        1,
      );
      return;
    }
    if (stance === "heavy") {
      const rest: Key = { t: 0, r: [0.2, -0.4, 0.35], dir: [-0.1, 0.95, 0.3], yaw: -0.2, lean: 0 };
      this.strike(
        pose,
        t,
        second
          ? [
              rest,
              { t: 0.3, r: [0.55, 0.0, -0.05], dir: [0.9, 0.35, -0.5], yaw: -0.9, lean: 0 },
              { t: 0.52, r: [-0.1, -0.35, 0.72], dir: [-0.8, -0.05, 0.6], yaw: 0.7, lean: 0.25 },
              { t: 0.66, r: [-0.3, -0.35, 0.5], dir: [-1, 0.1, -0.1], yaw: 0.85, lean: 0.2 },
              { ...rest, t: 1 },
            ]
          : [
              rest,
              { t: 0.34, r: [0.16, 0.42, 0.12], dir: [0.1, 0.55, -0.85], yaw: -0.25, lean: -0.2 },
              { t: 0.52, r: [0.08, -0.25, 0.75], dir: [0, 0.0, 1], yaw: 0.15, lean: 0.35 },
              { t: 0.64, r: [0.06, -0.55, 0.62], dir: [0, -0.5, 0.85], yaw: 0.2, lean: 0.5 },
              { ...rest, t: 1 },
            ],
        1,
      );
      return;
    }
    if (stance === "claw") {
      const rest: Key = { t: 0, r: [0.45, -0.4, 0.4], l: [-0.45, -0.4, 0.4], dir: [0, 0, 1] };
      this.strike(
        pose,
        t,
        second
          ? [
              rest,
              { t: 0.32, r: [0.35, 0.55, 0.05], l: [-0.35, 0.55, 0.05], dir: [0, 0, 1], lean: -0.25 },
              { t: 0.52, r: [0.2, -0.45, 0.72], l: [-0.2, -0.45, 0.72], dir: [0, 0, 1], lean: 0.55 },
              { t: 0.66, r: [0.2, -0.6, 0.6], l: [-0.2, -0.6, 0.6], dir: [0, 0, 1], lean: 0.6 },
              { ...rest, t: 1 },
            ]
          : [
              rest,
              { t: 0.24, r: [0.75, 0.3, -0.05], l: [-0.4, -0.4, 0.4], dir: [0, 0, 1], yaw: -0.6 },
              { t: 0.42, r: [-0.2, -0.25, 0.8], l: [-0.6, 0.0, 0.1], dir: [0, 0, 1], yaw: 0.6, lean: 0.25 },
              { t: 0.62, r: [0.3, -0.5, 0.4], l: [-0.75, 0.3, 0.0], dir: [0, 0, 1], yaw: 0.55, lean: 0.1 },
              { t: 0.78, r: [0.45, -0.4, 0.2], l: [0.15, -0.25, 0.8], dir: [0, 0, 1], yaw: -0.5, lean: 0.25 },
              { ...rest, t: 1 },
            ],
        0.8,
      );
      return;
    }
    if (stance === "bow" || stance === "gun") {
      // Shooters caught in a melee club and stab with what they have.
      const rest: Key = { t: 0, r: [0.2, -0.5, 0.35], l: [-0.4, -0.5, 0.35], dir: [-0.5, 0.7, 0.3] };
      this.strike(
        pose,
        t,
        [
          rest,
          { t: 0.32, r: [0.5, -0.2, -0.05], l: [-0.35, 0.1, 0.1], dir: [0.3, 0.5, 0.7], yaw: -0.6 },
          { t: 0.5, r: [0.05, -0.2, 0.8], l: [0.05, -0.15, 0.8], dir: [-0.3, 0.1, 0.9], yaw: 0.5, lean: 0.25 },
          { ...rest, t: 1 },
        ],
        0.8,
      );
      return;
    }
    // Blades, maces, axes and staffs: a downward cut and a sideways one.
    const rest: Key = { t: 0, r: [0.42, -0.4, 0.4], dir: [0, 0.8, 0.5] };
    this.strike(
      pose,
      t,
      second
        ? [
            rest,
            { t: 0.28, r: [-0.35, 0.05, 0.4], dir: [-0.9, 0.5, -0.2], yaw: 0.55 },
            { t: 0.48, r: [0.35, -0.12, 0.8], dir: [0.3, 0.0, 1], yaw: -0.2, lean: 0.15 },
            { t: 0.62, r: [0.75, -0.15, 0.35], dir: [1, 0.1, 0.1], yaw: -0.6, lean: 0.1 },
            { ...rest, t: 1 },
          ]
        : [
            rest,
            { t: 0.3, r: [0.6, 0.5, -0.05], dir: [0.35, 0.6, -0.8], yaw: -0.6, lean: -0.1 },
            { t: 0.48, r: [0.12, 0.0, 0.88], dir: [-0.15, 0.1, 1], yaw: 0.25, lean: 0.25 },
            { t: 0.6, r: [-0.18, -0.5, 0.62], dir: [-0.6, -0.55, 0.6], yaw: 0.6, lean: 0.32 },
            { ...rest, t: 1 },
          ],
      1,
    );
  }

  shoot(t: number, pose: Pose): void {
    const { s } = this.f;
    const { stance } = this;
    if (this.seat) this.sit(pose, 0);
    else {
      pose.shift(this.n("hips"), 0, -0.03 * s, 0);
      this.foot(pose, "R", -0.05 * s, 0, -0.2 * s);
      this.foot(pose, "L", 0.04 * s, 0, 0.2 * s);
    }
    const aimIn = ease(clamp01(t / 0.22)) * (1 - ease(clamp01((t - 0.82) / 0.18)));
    const kick = t > 0.6 ? Math.exp(-(t - 0.6) * 16) : 0;
    if (stance === "bow") {
      const draw = ease(clamp01((t - 0.2) / 0.32)) * (t < 0.6 ? 1 : 0);
      this.trunk(pose, -0.06 * aimIn, -0.95 * aimIn);
      this.hand(
        pose,
        "L",
        [lerp(-0.44, -1.25, aimIn) * 0.75, lerp(-0.66, 0.18, aimIn), lerp(0.36, 0.5, aimIn)],
        [lerp(0.2, 0.05, aimIn), 1, lerp(0.62, 0.05, aimIn)],
      );
      const left = pose.at(this.n("handL")).p;
      const head = pose.at(this.n("head")).p;
      const cheek = V(head.x - 0.1 * s, head.y + 0.02 * s, head.z + 0.05 * s);
      const string = left.clone().lerp(cheek, lerp(0.25, 1, draw));
      const chest = pose.at(this.n("chest")).q;
      const rest = this.spot(pose, [0.42, -0.78, 0.12]);
      pose.reach(
        [this.n("armR"), this.n("elbowR"), this.n("handR")],
        rest.lerp(string, aimIn),
        V(-0.9, 0.2, -0.6).applyQuaternion(chest),
        [0, 0, -1],
      );
      this.cloth(pose, 0.05, t);
      return;
    }
    if (stance === "gun") {
      this.trunk(pose, 0.08 * aimIn - 0.2 * kick, -0.5 * aimIn);
      const dirRest: V3 = [-0.62, 0.72, 0.3];
      const dirAim: V3 = [-0.5, 0.04 + 0.35 * kick, 0.88];
      this.hand(
        pose,
        "R",
        [lerp(0.16, 0.24, aimIn), lerp(-0.62, -0.06, aimIn), lerp(0.34, 0.34 - 0.14 * kick, aimIn)],
        [lerp(dirRest[0], dirAim[0], aimIn), lerp(dirRest[1], dirAim[1], aimIn), lerp(dirRest[2], dirAim[2], aimIn)],
      );
      this.support(pose, 0.36);
      pose.turn(this.n("head"), 0.12 * aimIn, 0, 0.18 * aimIn);
      this.cloth(pose, 0.05, t);
      return;
    }
    // Magic: gather, raise the staff, throw the spell forward.
    const cast: Key[] = [
      { t: 0, r: [0.55, -0.42, 0.42], l: [-0.45, -0.7, 0.2], dir: [0, 1, 0.08] },
      { t: 0.4, r: [0.5, 0.42, 0.25], l: [-0.6, 0.5, 0.2], dir: [0.05, 1, -0.25], lean: -0.2, yaw: -0.2 },
      { t: 0.6, r: [0.25, 0.05, 0.85], l: [-0.3, 0.1, 0.85], dir: [0, 0.75, 0.85], lean: 0.25, yaw: 0.1 },
      { t: 0.75, r: [0.28, 0.0, 0.8], l: [-0.32, 0.05, 0.8], dir: [0, 0.8, 0.8], lean: 0.2, yaw: 0.1 },
      { t: 1, r: [0.55, -0.42, 0.42], l: [-0.45, -0.7, 0.2], dir: [0, 1, 0.08] },
    ];
    const k = keysAt(cast, t);
    this.trunk(pose, k.lean, k.yaw);
    this.hand(pose, "R", k.r, stance === "claw" ? null : k.dir);
    this.hand(pose, "L", k.l as V3, null);
    this.cloth(pose, 0.12, t);
  }

  cheer(t: number, pose: Pose): void {
    const { s } = this.f;
    const up = 0.5 + 0.5 * wave(t, -0.25);
    if (this.seat) this.sit(pose, 0.03 * s * up);
    else {
      pose.shift(this.n("hips"), 0, (-0.05 + 0.05 * up) * s, 0);
      this.foot(pose, "R", -0.08 * s, 0, -0.04 * s);
      this.foot(pose, "L", 0.08 * s, 0, 0.06 * s);
    }
    this.trunk(pose, -0.12 * up, 0.1 * wave(t));
    if (this.twoHanded) {
      this.hand(pose, "R", [0.28, lerp(0.05, 0.6, up), 0.35], [-0.5, 0.75, 0.1]);
      this.support(pose, this.stance === "heavy" ? -0.2 : 0.4);
    } else {
      this.hand(pose, "R", [0.38, lerp(0.1, 0.85, up), 0.18], this.stance === "claw" ? null : [0.1, 1, 0.1]);
      this.hand(pose, "L", [-0.42, lerp(-0.3, this.shield ? 0.2 : 0.55, up), 0.3], this.shield ? [0, 0.8, 0.5] : null);
    }
    this.cloth(pose, 0.05, t);
  }

  /** Falls: struck back, knees give way, down on the back (or on the face). */
  die(t: number, pose: Pose, forward: boolean): void {
    const { f } = this;
    const { s } = f;
    const fall = ease(clamp01((t - 0.08) / 0.6));
    const settle = clamp01((t - 0.62) / 0.12);
    const bounce = Math.sin(settle * Math.PI) * 0.03;
    const sign = forward ? 1 : -1;
    const lie = 0.135 * s * Math.sqrt(f.build.bulk) + 0.02 * s;
    const knees = Math.sin(clamp01(t / 0.5) * Math.PI) * 0.35;
    pose.shift(
      this.n("hips"),
      0,
      (lie - f.hipY) * fall - knees * 0.3 * f.hipY * (1 - fall) + bounce * s,
      sign * 0.35 * s * fall,
    );
    const flat = sign * (Math.PI / 2) * fall;
    pose.turn(this.n("hips"), flat, 0.12 * fall, 0.08 * fall);
    pose.turn(this.n("spine"), -sign * 0.25 * (1 - fall) * clamp01(t * 6), 0.1 * fall, 0);
    pose.turn(this.n("head"), sign * 0.2 * fall * (forward ? -1 : 0.6), 0.5 * fall, 0);
    for (const [side, x] of [
      ["R", -1],
      ["L", 1],
    ] as const) {
      const spread = side === "R" ? 1 : 0.7;
      pose.turn(
        this.n(`arm${side}`),
        -0.5 * fall * (forward ? 1.6 : 0.3) - 0.5 * knees,
        0,
        x * (0.2 + 0.95 * fall * spread),
      );
      pose.turn(this.n(`elbow${side}`), -0.6 * fall * (side === "R" ? 0.5 : 1), 0, 0);
      pose.turn(
        this.n(`leg${side}`),
        (-0.9 * knees - 0.12 * fall * (side === "R" ? 1.8 : 0.2)) * 1,
        0,
        x * 0.16 * fall,
      );
      pose.turn(this.n(`knee${side}`), 1.7 * knees + 0.35 * fall * (side === "R" ? 1 : 0.15), 0, 0);
    }
    this.cloth(pose, -0.1 * fall, t);
  }
}

/** Movement of animals: feet follow footprints, spines and tails follow the feet. */
export class BeastMotion {
  constructor(readonly f: BeastFrame) {}

  private feet(pose: Pose, where: (id: string, front: boolean) => { y: number; z: number; pitch?: number }): void {
    for (const leg of this.f.legs) {
      const { y, z, pitch } = where(leg.id, leg.front);
      pose.reach(
        [`hip${leg.id}`, `hock${leg.id}`, `paw${leg.id}`],
        V(leg.foot[0], leg.foot[1] + y, leg.foot[2] + z),
        V(0, 0, leg.front ? 1 : -1),
        [0, 0, leg.front ? 1 : -1],
      );
      pose.setWorldTurn(`paw${leg.id}`, axis(1, 0, 0, pitch ?? 0));
    }
  }

  private heads(
    pose: Pose,
    move: (i: number, tag: string) => { neck: number; nape: number; head: number; yaw: number; jaw: number },
  ): void {
    this.f.headNames.forEach((_, i) => {
      const tag = i === 0 ? "" : `${i + 1}`;
      const m = move(i, tag);
      pose.turn(`neck${tag}`, m.neck, m.yaw * 0.5, 0);
      pose.turn(`nape${tag}`, m.nape, m.yaw * 0.5, 0);
      pose.turn(`bhead${tag}`, m.head, 0, 0);
      pose.turn(`jaw${tag}`, m.jaw, 0, 0);
    });
  }

  private tail(pose: Pose, t: number, lift: number, sway: number): void {
    pose.turn("tail", -lift, sway * wave(t), 0);
    pose.turn("tail2", -lift * 0.5, sway * 1.2 * wave(t, -0.15), 0);
    pose.turn("tail3", -lift * 0.3, sway * 1.4 * wave(t, -0.3), 0);
  }

  /** Wings: 0 = folded along the back, 1 = spread; `beat` is the angle of the stroke. */
  private wings(pose: Pose, spread: number, beat: number, lag: number): void {
    if (this.f.wings) wingPose(pose, spread, beat, lag);
  }

  idle(t: number, pose: Pose, air: boolean): void {
    const { s } = this.f;
    const breath = wave(t);
    if (air) {
      this.hover(t, pose, 0);
      return;
    }
    pose.shift("root", 0, 0.008 * s * breath, 0);
    this.heads(pose, (i) => ({
      neck: 0.04 * breath,
      nape: 0.05 * wave(t, 0.2 + i * 0.3),
      head: 0.05 * wave(t, 0.4 + i * 0.3),
      yaw: 0.22 * wave(t, i * 0.37),
      jaw: 0.04 + 0.03 * breath,
    }));
    this.tail(pose, t, 0, 0.18);
    this.wings(pose, 0.0, 0.05 * breath, 0);
    this.feet(pose, () => ({ y: 0, z: 0 }));
  }

  private hover(t: number, pose: Pose, forward: number): void {
    const { s, f } = { s: this.f.s, f: this.f };
    const beat = wave(t);
    pose.shift("root", 0, -0.14 * s * wave(t, -0.18) * f.build.wingSpan, 0);
    pose.turn("root", lerp(-0.32, 0.02, forward), 0, 0);
    pose.turn("bchest", lerp(-0.1, 0.0, forward), 0, 0);
    this.heads(pose, (i) => ({
      neck: lerp(0.3, 0.42, forward) + 0.04 * wave(t, 0.3 + i * 0.3),
      nape: lerp(0.2, 0.1, forward),
      head: lerp(-0.1, -0.25, forward),
      yaw: 0.12 * wave(t, i * 0.37),
      jaw: 0.08,
    }));
    this.tail(pose, t, lerp(0.1, 0.25, forward), 0.12);
    this.wings(pose, 1, 0.12 + 0.62 * beat, 0.45 * wave(t, -0.2));
    // Legs hang under the body, or are tucked back in flight.
    for (const leg of f.legs) {
      const back = lerp(0.35, 1.15, forward) * (leg.front ? 0.7 : 1);
      pose.turn(`hip${leg.id}`, back + 0.06 * wave(t, leg.front ? 0.2 : 0.4), 0, 0);
      pose.turn(`hock${leg.id}`, leg.front ? 0.75 : -0.6, 0, 0);
      pose.turn(`paw${leg.id}`, 0.5, 0, 0);
    }
  }

  distance(run: number): number {
    const leg = this.f.legs[0]?.hip[1] ?? 1;
    return run ? leg * 2.7 : leg * 1.25;
  }

  walk(t: number, pose: Pose, air: boolean): void {
    if (air) {
      this.hover(t, pose, 0.7);
      return;
    }
    const { s } = this.f;
    const leg = this.f.legs[0]?.hip[1] ?? 1;
    const duty = 0.62;
    const step = this.distance(0) * duty;
    pose.shift("root", 0.01 * s * wave(t), 0.012 * s * Math.cos(t * TAU * 2), 0);
    pose.turn("root", 0, 0.03 * wave(t), 0.02 * wave(t, 0.25));
    this.heads(pose, (i) => ({
      neck: 0.05 * wave(t * 2, i * 0.2),
      nape: 0.03,
      head: -0.04 * wave(t * 2),
      yaw: 0.05 * wave(t, i * 0.3),
      jaw: 0.04,
    }));
    this.tail(pose, t, 0.08, 0.14);
    this.wings(pose, 0, 0.03 * wave(t * 2), 0);
    const phase: Record<string, number> = { BL: 0, FL: 0.25, BR: 0.5, FR: 0.75 };
    this.feet(pose, (id) => gaitFoot((t + (phase[id] as number)) % 1, duty, step, leg * 0.16));
  }

  run(t: number, pose: Pose, air: boolean): void {
    if (air) {
      this.hover(t, pose, 1);
      return;
    }
    const { s } = this.f;
    const leg = this.f.legs[0]?.hip[1] ?? 1;
    const duty = 0.3;
    const step = this.distance(1) * duty;
    const rock = wave(t, 0.1);
    pose.shift("root", 0, (0.05 * wave(t, 0.35) - 0.03) * s, 0);
    pose.turn("root", 0.1 * rock, 0, 0);
    pose.turn("bchest", -0.14 * wave(t, 0.2), 0, 0);
    this.heads(pose, (i) => ({
      neck: 0.16 - 0.12 * rock + 0.03 * i,
      nape: 0.06,
      head: -0.1 + 0.08 * rock,
      yaw: 0.05 * wave(t, i * 0.3),
      jaw: 0.14,
    }));
    this.tail(pose, t, 0.75, 0.08);
    this.wings(pose, 0.12, 0.1 * rock, 0);
    // A gallop: hind pair pushes, then the fore pair reaches.
    const phase: Record<string, number> = { BL: 0, BR: 0.12, FL: 0.48, FR: 0.6 };
    this.feet(pose, (id) => gaitFoot((t + 1 - (phase[id] as number)) % 1, duty, step, leg * 0.42));
  }

  attack(t: number, pose: Pose, air: boolean, ridden: boolean, second: boolean): void {
    const { s, f } = { s: this.f.s, f: this.f };
    const wind = Math.sin(clamp01(t / 0.4) * Math.PI * 0.5) * (1 - ease(clamp01((t - 0.36) / 0.14)));
    const hit = ease(clamp01((t - 0.36) / 0.12)) * (1 - ease(clamp01((t - 0.58) / 0.4)));
    if (air) {
      this.hover(t * 2, pose, 0);
      pose.shift("root", 0, -0.2 * s * hit, 0.45 * s * hit);
      pose.turn("root", 0.35 * hit - 0.25 * wind, 0, 0);
      for (const leg of f.legs) if (leg.front) pose.turn(`hip${leg.id}`, -1.5 * hit, 0, 0);
      this.heads(pose, (i) => ({
        neck: 0.4 * hit - 0.35 * wind,
        nape: 0.2 * hit - 0.2 * wind,
        head: -0.2 * hit,
        yaw: 0.1 * i,
        jaw: 0.6 * Math.max(wind, hit * 0.6),
      }));
      return;
    }
    const rear = (second && !ridden ? 0.62 : ridden ? 0.2 : 0.16) * wind;
    pose.turn("root", -rear + 0.1 * hit, 0, 0);
    pose.shift("root", 0, 0.1 * rear * s, (0.24 * hit - 0.1 * wind) * s);
    this.heads(pose, (i) => ({
      neck: -0.38 * wind + 0.45 * hit,
      nape: -0.2 * wind + 0.25 * hit,
      head: 0.1 * wind - 0.2 * hit,
      yaw: (i === 0 ? 0.25 * (second ? 1 : -1) : i === 1 ? -0.3 : 0.3) * hit,
      jaw: (ridden ? 0.2 : 0.62) * Math.max(wind, (t < 0.48 ? 1 : 0.25) * hit),
    }));
    this.tail(pose, t, 0.2 * wind, 0.35);
    this.wings(pose, 0.55 * wind + 0.25 * hit, 0.7 * wind, 0);
    const paw = Math.sin(clamp01((t - 0.08) / 0.55) * Math.PI);
    this.feet(pose, (id, front) => {
      if (!front) return { y: 0, z: 0 };
      const mine = second || id === "FR";
      if (!mine) return { y: 0, z: 0.05 * s * hit };
      return {
        y: paw * 0.5 * (f.legs[0]?.hip[1] ?? 1),
        z: (0.55 * hit + 0.12 * wind) * (f.legs[0]?.hip[1] ?? 1),
        pitch: -0.6 * paw,
      };
    });
  }

  die(t: number, pose: Pose): void {
    const { f } = this;
    const { s } = f;
    const fall = ease(clamp01((t - 0.1) / 0.55));
    const root = pose.rig.rest("root");
    const girth = Math.max(...f.a.trunk.map((x) => x[2])) * s * Math.sqrt(f.build.bulk);
    const buckle = Math.sin(clamp01(t / 0.55) * Math.PI);
    pose.shift("root", 0.3 * girth * fall, (girth * 0.9 - root[1]) * fall - 0.12 * buckle * root[1] * (1 - fall), 0);
    pose.turn("root", 0.1 * buckle, 0, -(Math.PI / 2) * 0.96 * fall);
    this.heads(pose, (i) => ({
      neck: 0.3 * fall - 0.3 * buckle,
      nape: 0.25 * fall,
      head: 0.1 * fall,
      yaw: (0.1 + 0.15 * i) * fall,
      jaw: 0.35 * fall,
    }));
    this.tail(pose, 0.1, -0.1 * fall, 0.2);
    this.wings(pose, 0.35 * fall, 0.25 * fall, 0.2 * fall);
    f.legs.forEach((leg, i) => {
      pose.turn(
        `hip${leg.id}`,
        (leg.front ? -0.35 : 0.3) * fall + 0.4 * buckle * (leg.front ? -1 : 1) * 0.6,
        0,
        (i % 2 ? 0.12 : -0.2) * fall,
      );
      pose.turn(`hock${leg.id}`, (leg.front ? 0.6 : -0.5) * Math.max(buckle, fall * 0.7), 0, 0);
    });
  }

  cheer(t: number, pose: Pose, air: boolean): void {
    if (air) {
      this.hover(t, pose, 0);
      return;
    }
    const roar = ease(clamp01(t / 0.3)) * (1 - ease(clamp01((t - 0.7) / 0.3)));
    this.heads(pose, (i) => ({
      neck: -0.35 * roar,
      nape: -0.25 * roar,
      head: -0.1 * roar + 0.03 * wave(t * 6),
      yaw: 0.12 * wave(t, i * 0.3),
      jaw: 0.6 * roar,
    }));
    this.tail(pose, t, 0.25 * roar, 0.25);
    this.wings(pose, 0.9 * roar, 0.5 * roar + 0.1 * wave(t * 4) * roar, 0);
    this.feet(pose, () => ({ y: 0, z: 0 }));
  }
}

function gaitFoot(p: number, duty: number, step: number, lift: number) {
  if (p < duty) return { y: 0, z: step / 2 - (step * p) / duty, pitch: 0 };
  const q = (p - duty) / (1 - duty);
  return { y: lift * Math.sin(q * Math.PI), z: -step / 2 + step * ease(q), pitch: lerp(1.1, -0.2, q) };
}

/** Folded wings lie back along the body; spread ones beat around the shoulder. */
export function wingPose(pose: Pose, spread: number, beat: number, lag: number, prefix = ""): void {
  const fold = 1 - spread;
  for (const [side, x] of [
    ["L", 1],
    ["R", -1],
  ] as const) {
    const turn = (name: string, up: number, back: number, twist: number) => {
      const q = pose.rot[pose.rig.index(`${prefix}${name}${side}`)] as Quaternion;
      q.multiply(axis(0, 0, 1, x * up))
        .multiply(axis(0, 1, 0, x * back))
        .multiply(axis(1, 0, 0, twist));
    };
    turn("wing", beat + 0.95 * fold, 0.5 * fold, -0.15 * spread * Math.sign(beat || 1) * Math.min(1, Math.abs(beat)));
    turn("wrist", lag * 0.6 - 1.5 * fold, 0.9 * fold, 0);
    turn("tip", lag * 0.8 - 0.45 * fold, 0.9 * fold, 0);
  }
}

export class BirdMotion {
  constructor(readonly f: BirdFrame) {}
  fly(t: number, pose: Pose, fast: number): void {
    const { s } = this.f;
    pose.shift("root", 0, -0.05 * s * wave(t, -0.15), 0);
    pose.turn("root", lerp(-0.25, 0.05, fast), 0, 0);
    pose.turn("bhead", lerp(0.2, -0.05, fast), 0, 0);
    pose.turn("tail", 0.1 * wave(t), 0, 0);
    wingPose(pose, 1, 0.15 + 0.85 * wave(t), 0.55 * wave(t, -0.2));
  }
  attack(t: number, pose: Pose): void {
    const { s } = this.f;
    const dive = Math.sin(clamp01(t) * Math.PI);
    this.fly((t * 3) % 1, pose, 0);
    pose.shift("root", 0, -0.35 * s * dive, 0.4 * s * dive);
    pose.turn("root", 0.6 * Math.sin(t * TAU), 0, 0);
  }
  die(t: number, pose: Pose): void {
    const { s } = this.f;
    const fall = ease(clamp01(t / 0.6));
    pose.shift("root", 0, -0.2 * s * fall, 0);
    pose.turn("root", 0.3 * fall, 0.6 * fall, 2.7 * fall);
    wingPose(pose, 1 - 0.4 * fall, 0.4 * fall, 0.3 * fall);
  }
}

export type { Clip, HumanParts };
