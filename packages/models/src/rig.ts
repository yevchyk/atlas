import { Matrix4, Quaternion, Vector3 } from "three";
import type { V3 } from "./mesh";

export interface Joint {
  name: string;
  parent: number;
  /** Place in the resting model. Joints rest unrotated, which keeps all the maths readable. */
  rest: V3;
}

/** A skeleton in its resting pose. */
export class Rig {
  readonly joints: Joint[] = [];
  private byName = new Map<string, number>();

  add(name: string, parent: string | null, rest: V3): number {
    const index = this.joints.length;
    const up = parent === null ? -1 : this.index(parent);
    this.joints.push({ name, parent: up, rest });
    this.byName.set(name, index);
    return index;
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  index(name: string): number {
    const i = this.byName.get(name);
    if (i === undefined) throw new Error(`the rig has no joint "${name}"`);
    return i;
  }

  rest(name: string): V3 {
    return (this.joints[this.index(name)] as Joint).rest;
  }
}

const v = (p: V3) => new Vector3(p[0], p[1], p[2]);

/** One moment of an animation: how every joint is turned and moved against the resting pose. */
export class Pose {
  readonly rot: Quaternion[];
  readonly move: Vector3[];

  constructor(readonly rig: Rig) {
    this.rot = rig.joints.map(() => new Quaternion());
    this.move = rig.joints.map(() => new Vector3());
  }

  /** Turns a joint around its own axes, in radians, on top of what it already has. */
  turn(name: string, x: number, y = 0, z = 0): void {
    const q = this.rot[this.rig.index(name)] as Quaternion;
    q.multiply(axis(1, 0, 0, x))
      .multiply(axis(0, 1, 0, y))
      .multiply(axis(0, 0, 1, z));
  }

  shift(name: string, x: number, y: number, z: number): void {
    (this.move[this.rig.index(name)] as Vector3).add(new Vector3(x, y, z));
  }

  /** Where a joint is and how it is turned, in model space. */
  world(index: number): { p: Vector3; q: Quaternion } {
    const joint = this.rig.joints[index] as Joint;
    const own = this.rot[index] as Quaternion;
    const offset = this.move[index] as Vector3;
    if (joint.parent < 0) return { p: v(joint.rest).add(offset), q: own.clone() };
    const up = this.world(joint.parent);
    const parent = this.rig.joints[joint.parent] as Joint;
    const local = v(joint.rest).sub(v(parent.rest)).add(offset);
    return { p: local.applyQuaternion(up.q).add(up.p), q: up.q.clone().multiply(own) };
  }

  at(name: string): { p: Vector3; q: Quaternion } {
    return this.world(this.rig.index(name));
  }

  /** Sets a joint's turn so that it ends up turned by `q` in model space. */
  setWorldTurn(name: string, q: Quaternion): void {
    const i = this.rig.index(name);
    const parent = (this.rig.joints[i] as Joint).parent;
    const up = parent < 0 ? new Quaternion() : this.world(parent).q;
    (this.rot[i] as Quaternion).copy(up.invert().multiply(q));
  }

  /**
   * Bends a two-bone limb (hip–knee–foot, shoulder–elbow–hand) so that its end reaches `target`.
   * `pole` is the side the middle joint points to; `restPole` is where it points in the resting model.
   */
  reach(names: readonly [string, string, string], target: Vector3, pole: Vector3, restPole: V3): void {
    const [a, b, c] = names;
    const ra = v(this.rig.rest(a));
    const rb = v(this.rig.rest(b));
    const rc = v(this.rig.rest(c));
    const upper = rb.clone().sub(ra);
    const lower = rc.clone().sub(rb);
    const l1 = upper.length();
    const l2 = lower.length();
    const from = this.at(a).p;
    const to = target.clone().sub(from);
    const reach = Math.min(Math.max(to.length(), Math.abs(l1 - l2) * 1.02 + 1e-4), (l1 + l2) * 0.999);
    const dir = to.lengthSq() < 1e-10 ? new Vector3(0, -1, 0) : to.normalize();
    const side = pole.clone().addScaledVector(dir, -pole.dot(dir));
    if (side.lengthSq() < 1e-8) side.set(0, 0, 1).addScaledVector(dir, -dir.z);
    side.normalize();
    const cos = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach);
    const along = Math.min(1, Math.max(-1, cos));
    const off = Math.sqrt(1 - along * along);
    const d1 = dir.clone().multiplyScalar(along).addScaledVector(side, off);
    const knee = from.clone().addScaledVector(d1, l1);
    const end = from.clone().addScaledVector(dir, reach);
    const d2 = end.sub(knee).normalize();
    this.setWorldTurn(a, turnBetween(upper.normalize(), v(restPole), d1, side));
    this.setWorldTurn(b, turnBetween(lower.normalize(), v(restPole), d2, side));
  }

  /** Points a joint's resting `axis` along `dir`, keeping its resting `up` as close to `want` as it can. */
  aim(name: string, restAxis: V3, dir: Vector3, restUp: V3, want: Vector3): void {
    this.setWorldTurn(name, turnBetween(v(restAxis), v(restUp), dir.clone().normalize(), want));
  }

  /** Mixes in another pose of the same rig. */
  blend(other: Pose, t: number): this {
    this.rot.forEach((q, i) => {
      q.slerp(other.rot[i] as Quaternion, t);
    });
    this.move.forEach((p, i) => {
      p.lerp(other.move[i] as Vector3, t);
    });
    return this;
  }

  /** Skinning matrices (rows of 3×4) for every joint, one after another: 12 numbers each. */
  write(out: Float32Array, offset: number): void {
    const worlds: Matrix4[] = [];
    this.rig.joints.forEach((joint, i) => {
      const parent = joint.parent < 0 ? null : (this.rig.joints[joint.parent] as Joint);
      const local = v(joint.rest)
        .sub(parent ? v(parent.rest) : new Vector3())
        .add(this.move[i] as Vector3);
      const m = new Matrix4().compose(local, this.rot[i] as Quaternion, new Vector3(1, 1, 1));
      if (parent) m.premultiply(worlds[joint.parent] as Matrix4);
      worlds.push(m);
      const skin = m.clone().multiply(new Matrix4().makeTranslation(-joint.rest[0], -joint.rest[1], -joint.rest[2]));
      const e = skin.elements;
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) out[offset + i * 12 + row * 4 + col] = e[col * 4 + row] as number;
      }
    });
  }
}

export function axis(x: number, y: number, z: number, angle: number): Quaternion {
  return new Quaternion().setFromAxisAngle(new Vector3(x, y, z), angle);
}

/** The turn that takes direction `a` (with `aUp` beside it) to direction `b` (with `bUp` beside it). */
export function turnBetween(a: Vector3, aUp: Vector3, b: Vector3, bUp: Vector3): Quaternion {
  const basis = (dir: Vector3, up: Vector3) => {
    const d = dir.clone().normalize();
    const u = up.clone().addScaledVector(d, -up.dot(d));
    if (u.lengthSq() < 1e-8) u.set(Math.abs(d.x) < 0.9 ? 1 : 0, Math.abs(d.x) < 0.9 ? 0 : 1, 0).addScaledVector(d, 0);
    u.addScaledVector(d, -u.dot(d)).normalize();
    return new Matrix4().makeBasis(d, u, new Vector3().crossVectors(d, u));
  };
  const from = basis(a, aUp);
  const to = basis(b, bUp);
  return new Quaternion().setFromRotationMatrix(to.multiply(from.transpose()));
}

export interface Clip {
  name: string;
  /** Length at normal speed, seconds. */
  seconds: number;
  frames: number;
  loop: boolean;
  /** Metres the feet cover in one loop: playback follows the real speed, so feet do not slide. */
  distance: number;
  sample: (t: number, pose: Pose) => void;
}
