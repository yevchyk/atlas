import { MathUtils, PerspectiveCamera, Raycaster, Vector2, Vector3 } from "three";
import type { Look } from "./plan";

/** Where the eye is on a flight and what it looks at, metres. */
export interface Frame {
  eye: readonly [number, number, number];
  look: readonly [number, number, number];
}

interface State {
  x: number;
  y: number;
  z: number;
  far: number;
  turn: number;
  lean: number;
}

const parts = ["x", "y", "z", "far", "turn", "lean"] as const;

/** Two fingers that only come together always turn a little too: the town follows after so many pixels of the arc. */
const twist = 28;

/** Nobody wants to wait for a camera: a flight can be ended by a touch at any moment. */
interface Flight {
  frames: readonly Frame[];
  /** Length of the way up to each frame, 0..1. */
  marks: number[];
  seconds: number;
  time: number;
  done: (() => void) | undefined;
}

/**
 * The camera of the town: it hangs over a place and goes round it. One finger turns, two fingers pinch, twist
 * and drag; a mouse turns, drags with the right button and zooms with the wheel. When nobody touches it, it
 * drifts round by itself, and it can fly along a line like a bird.
 */
export class TownCamera {
  readonly camera = new PerspectiveCamera(38, 1, 0.5, 2000);
  private goal: State = { x: 0, y: 10, z: 0, far: 140, turn: 0, lean: 0.4 };
  private now: State = { ...this.goal };
  private fingers = new Map<number, { x: number; y: number }>();
  private start = { x: 0, y: 0, moved: false, button: 0 };
  private spin = { turn: 0, lean: 0 };
  /** Two fingers: how far they have turned, the least distance between them, and whether they mean to turn. */
  private grip = { turn: 0, least: 0, turns: false };
  /** Where the eye was before it came nearer to somebody. */
  private wide: State | null = null;
  private keys = new Set<string>();
  private flight: Flight | null = null;
  private ray = new Raycaster();
  private touched = performance.now();
  private off = new AbortController();
  private size = { w: 1, h: 1 };
  private shift = { x: 0, y: 0 };
  private pull = 9;
  /** Pixels under the panel at the bottom and on the right. */
  covered = 0;
  aside = 0;
  /** Seconds without a touch until the camera begins to drift; 0 keeps it still. Plates must not leave from under a finger. */
  drift = 40;
  onTap: ((x: number, y: number) => void) | null = null;
  /** Where the eye goes when a flight is cut short: half way it may hang among the trees or behind a hill. */
  onCut: (() => void) | null = null;

  constructor(
    private readonly element: HTMLElement,
    private readonly heightAt: (x: number, z: number) => number,
    private readonly limits = { near: 13, far: 235, reach: 74 },
  ) {
    element.style.touchAction = "none";
    const { signal } = this.off;
    element.addEventListener("pointerdown", (e) => this.down(e), { signal });
    element.addEventListener("pointermove", (e) => this.move(e), { signal });
    element.addEventListener("pointerup", (e) => this.up(e), { signal });
    element.addEventListener("pointercancel", (e) => this.up(e, true), { signal });
    element.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    element.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.touch();
        this.zoom(Math.exp(MathUtils.clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.008 : 0.0015)));
      },
      { signal, passive: false },
    );
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT|BUTTON|^A$/.test(e.target.tagName);
    window.addEventListener(
      "keydown",
      (e) => {
        if (typing(e) || e.ctrlKey || e.metaKey || !/^(Arrow|Key[WASDQE]$)/.test(e.code)) return;
        this.touch();
        this.keys.add(e.code);
      },
      { signal },
    );
    window.addEventListener("keyup", (e) => this.keys.delete(e.code), { signal });
    window.addEventListener("blur", () => this.keys.clear(), { signal });
  }

  /** The player has taken over: a flight ends at once. */
  touch(): void {
    this.touched = performance.now();
    if (!this.flight) return;
    const { done } = this.flight;
    this.flight = null;
    this.takeOver();
    this.onCut?.();
    done?.();
  }

  /** Nobody has touched it for a while and nothing is being flown to. */
  get quiet(): boolean {
    return !this.flight && this.fingers.size === 0 && performance.now() - this.touched > 4000;
  }
  get flying(): boolean {
    return this.flight !== null;
  }
  get turn(): number {
    return this.now.turn;
  }
  get distance(): number {
    return this.flight ? 80 : this.now.far;
  }

  resize(width: number, height: number): void {
    this.size = { w: width, h: height };
    this.camera.aspect = width / Math.max(1, height);
    // A tall screen sees as much across as a wide one sees down.
    this.camera.fov = this.camera.aspect < 0.62 ? 58 : this.camera.aspect < 0.9 ? 48 : 38;
    this.camera.setViewOffset(width, height, this.shift.x, this.shift.y, width, height);
  }

  /** The same picture on this screen: a tall one needs more distance. */
  framed(look: Look): Look {
    return { ...look, far: look.far * (this.camera.aspect < 0.62 ? 1.04 : 1) };
  }

  /** Goes to hang over a place. */
  look(x: number, z: number, look: Look, jump = false, up = 2.5): void {
    this.flight = null;
    this.wide = null;
    const turn = this.now.turn + MathUtils.euclideanModulo(look.turn - this.now.turn + Math.PI, Math.PI * 2) - Math.PI;
    this.goal = { x, y: this.heightAt(x, z) + up, z, far: this.framed(look).far, turn, lean: look.lean };
    this.spin.turn = this.spin.lean = 0;
    // Quick enough not to be waited for, slow enough not to lose one's way.
    this.pull = 4.6;
    if (jump) {
      this.now = { ...this.goal };
      this.place();
    }
  }

  /** Comes nearer to a place, to a part of the distance, as a neighbour bends down; `back` rises again. */
  peek(x: number, z: number, part: number): void {
    this.wide ??= { ...this.goal };
    const far = Math.max(this.limits.near, this.goal.far * part);
    this.goal = { ...this.goal, x, z, y: this.heightAt(x, z) + 1.2, far };
    this.pull = 3.4;
  }

  /** Back from a `peek`, unless the player has moved the eye meanwhile. */
  back(): void {
    if (!this.wide) return;
    this.goal = this.wide;
    this.wide = null;
    this.pull = 2.6;
  }

  /** Flies along the frames as a bird would. */
  fly(frames: readonly Frame[], seconds: number, done?: () => void): void {
    if (frames.length < 2) {
      done?.();
      return;
    }
    let sum = 0;
    const marks = [0];
    for (let i = 1; i < frames.length; i++) {
      const [a, b] = [frames[i - 1] as Frame, frames[i] as Frame];
      sum += Math.hypot(b.eye[0] - a.eye[0], b.eye[1] - a.eye[1], b.eye[2] - a.eye[2]) + 6;
      marks.push(sum);
    }
    this.flight = { frames, marks: marks.map((m) => m / sum), seconds, time: 0, done };
    this.spin.turn = this.spin.lean = 0;
  }

  /** From here to the frames: the flight begins where the eye is now. */
  here(): Frame {
    const e = this.camera.position;
    const way = this.camera.getWorldDirection(new Vector3()).multiplyScalar(40).add(e);
    return { eye: [e.x, e.y, e.z], look: [way.x, way.y, way.z] };
  }

  private zoom(step: number): void {
    this.pull = 9;
    this.wide = null;
    this.goal.far = MathUtils.clamp(this.goal.far * step, this.limits.near, this.limits.far);
  }

  private down(e: PointerEvent): void {
    // The touch that ends a flight chooses nothing: the player has only asked to stop.
    const stops = this.flying;
    this.touch();
    this.element.setPointerCapture?.(e.pointerId);
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.spin.turn = this.spin.lean = 0;
    if (!stops) this.pull = 12;
    if (this.fingers.size === 1) this.start = { x: e.clientX, y: e.clientY, moved: stops, button: e.button };
    else this.start.moved = true;
    this.grip = { turn: 0, least: Number.POSITIVE_INFINITY, turns: false };
  }

  private move(e: PointerEvent): void {
    const old = this.fingers.get(e.pointerId);
    if (!old) return;
    const at = performance.now();
    const past = Math.max(8, at - this.touched) / 1000;
    this.touched = at;
    const [dx, dy] = [e.clientX - old.x, e.clientY - old.y];
    if (Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) > (e.pointerType === "touch" ? 10 : 5)) {
      this.start.moved = true;
    }
    if (this.start.moved) this.wide = null;
    if (this.start.moved && this.fingers.size === 1) {
      if (this.start.button === 2) this.pan(dx, dy);
      else {
        const k = 3.6 / Math.min(this.size.w, this.size.h);
        this.goal.turn -= dx * k;
        this.goal.lean += dy * k * 0.7;
        // The town goes on turning for a moment at the speed of the finger, but never like a top.
        const swing = (old: number, step: number) => MathUtils.clamp((old + step / past) / 2, -2.4, 2.4);
        this.spin.turn = swing(this.spin.turn, -dx * k);
        this.spin.lean = swing(this.spin.lean, dy * k * 0.7);
        this.limit();
      }
    } else if (this.fingers.size === 2) {
      const other = [...this.fingers.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const [ax, ay, bx, by] = [old.x - other.x, old.y - other.y, e.clientX - other.x, e.clientY - other.y];
        this.zoom(Math.max(12, Math.hypot(ax, ay)) / Math.max(12, Math.hypot(bx, by)));
        let turn = Math.atan2(by, bx) - Math.atan2(ay, ax);
        if (turn > Math.PI) turn -= Math.PI * 2;
        if (turn < -Math.PI) turn += Math.PI * 2;
        const { grip } = this;
        grip.turn += turn;
        grip.least = Math.min(grip.least, Math.max(12, Math.hypot(ax, ay)));
        grip.turns ||= Math.abs(grip.turn) * (grip.least / 2) > twist;
        if (grip.turns) this.goal.turn += turn;
        this.pan(dx / 2, dy / 2);
        this.pull = 12;
      }
    }
    old.x = e.clientX;
    old.y = e.clientY;
  }

  private up(e: PointerEvent, cancelled = false): void {
    // A finger that has stopped before it left throws nothing.
    if (performance.now() - this.touched > 90) this.spin.turn = this.spin.lean = 0;
    this.touched = performance.now();
    if (!this.fingers.delete(e.pointerId) || this.fingers.size > 0) return;
    if (!this.start.moved && !cancelled && this.start.button === 0) this.onTap?.(e.clientX, e.clientY);
  }

  private pan(dx: number, dy: number): void {
    const k = (this.now.far * 1.25) / this.size.h;
    const [s, c] = [Math.sin(this.now.turn), Math.cos(this.now.turn)];
    this.goal.x += (-dx * c - dy * s * 1.4) * k;
    this.goal.z += (dx * s - dy * c * 1.4) * k;
    this.limit();
  }

  private limit(): void {
    const g = this.goal;
    const far = Math.hypot(g.x, g.z);
    if (far > this.limits.reach) {
      g.x *= this.limits.reach / far;
      g.z *= this.limits.reach / far;
    }
    g.lean = MathUtils.clamp(g.lean, 0.06, 1.25);
  }

  /** The ray under a pixel, for finding what was touched. */
  rayAt(x: number, y: number): Raycaster {
    const box = this.element.getBoundingClientRect();
    this.ray.setFromCamera(
      new Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2),
      this.camera,
    );
    return this.ray;
  }

  private place(): void {
    const { x, y, z, far, turn, lean } = this.now;
    const eye = this.camera.position.set(
      x + Math.sin(turn) * Math.cos(lean) * far,
      y + Math.sin(lean) * far,
      z + Math.cos(turn) * Math.cos(lean) * far,
    );
    // Not through the hill.
    eye.y = Math.max(eye.y, this.heightAt(eye.x, eye.z) + 2.2, 2.2);
    this.camera.lookAt(x, y, z);
    this.camera.updateMatrixWorld();
  }

  /** After a flight: the same eye, now hanging over the place it was looking at. */
  private takeOver(): void {
    const eye = this.camera.position;
    const way = this.camera.getWorldDirection(new Vector3());
    let far = 24;
    for (; far < 150; far += 4) {
      const [x, y, z] = [eye.x + way.x * far, eye.y + way.y * far, eye.z + way.z * far];
      if (y < this.heightAt(x, z) + 1) break;
    }
    const at = eye.clone().addScaledVector(way, far);
    const lean = Math.asin(MathUtils.clamp(-way.y, -1, 1));
    this.now = { x: at.x, y: at.y, z: at.z, far, turn: Math.atan2(-way.x, -way.z), lean };
    this.goal = { ...this.now };
    this.limit();
    this.goal.far = MathUtils.clamp(far, this.limits.near, this.limits.far);
    this.pull = 2.4;
  }

  private flyOn(f: Flight, dt: number): void {
    f.time = Math.min(f.seconds, f.time + dt);
    const t = f.time / f.seconds;
    // Gently off, gently down.
    const s = t < 0.12 ? (t * t) / 0.24 : t > 0.88 ? 0.88 - ((1 - t) * (1 - t)) / 0.24 : t - 0.06;
    const share = s / 0.88;
    let i = 0;
    while (i + 2 < f.marks.length && share > (f.marks[i + 1] as number)) i++;
    const [m0, m1] = [f.marks[i] as number, f.marks[i + 1] as number];
    const k = MathUtils.clamp((share - m0) / (m1 - m0 || 1), 0, 1);
    const at = (j: number) => f.frames[MathUtils.clamp(j, 0, f.frames.length - 1)] as Frame;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const soft = (what: "eye" | "look", j: 0 | 1 | 2) => {
      const [p, q, r, u] = [a[what][j], b[what][j], c[what][j], d[what][j]];
      return 0.5 * (2 * q + (r - p) * k + (2 * p - 5 * q + 4 * r - u) * k * k + (3 * q - p - 3 * r + u) * k ** 3);
    };
    const eye = this.camera.position.set(soft("eye", 0), soft("eye", 1), soft("eye", 2));
    eye.y = Math.max(eye.y, this.heightAt(eye.x, eye.z) + 2, 1.6);
    this.camera.lookAt(soft("look", 0), soft("look", 1), soft("look", 2));
    this.camera.updateMatrixWorld();
    if (t < 1) return;
    this.flight = null;
    this.takeOver();
    f.done?.();
  }

  update(dt: number): void {
    const { w, h } = this.size;
    const y = Math.min(this.covered, h * 0.7) / 2 - this.shift.y;
    const x = Math.min(this.aside, w * 0.6) / 2 - this.shift.x;
    if (Math.abs(x) + Math.abs(y) > 0.5) {
      const k = 1 - Math.exp(-dt * 6);
      this.shift.x += x * k;
      this.shift.y += y * k;
      this.camera.setViewOffset(w, h, this.shift.x, this.shift.y, w, h);
    }
    if (this.flight) {
      this.flyOn(this.flight, dt);
      return;
    }
    const g = this.goal;
    const has = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    if (this.keys.size > 0) {
      this.touched = performance.now();
      g.turn += (has("KeyQ") - has("KeyE")) * dt * 1.3;
      const step = 620 * dt;
      this.pan(
        (has("KeyA", "ArrowLeft") - has("KeyD", "ArrowRight")) * step,
        (has("KeyW", "ArrowUp") - has("KeyS", "ArrowDown")) * step,
      );
    }
    if (this.fingers.size === 0) {
      g.turn += this.spin.turn * dt;
      g.lean += this.spin.lean * dt;
      const slow = Math.exp(-dt * 4.5);
      this.spin.turn *= slow;
      this.spin.lean *= slow;
      if (this.drift > 0 && performance.now() - this.touched > this.drift * 1000) g.turn += dt * 0.025;
    }
    this.limit();
    // The eye hangs over the ground, terraces are not flat.
    const ease = 1 - Math.exp(-dt * this.pull);
    for (const k of parts) this.now[k] += (g[k] - this.now[k]) * ease;
    this.place();
  }

  dispose(): void {
    this.off.abort();
    this.keys.clear();
  }
}
