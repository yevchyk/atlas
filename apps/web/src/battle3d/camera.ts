import { MathUtils, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from "three";
import { before, company, frameAll, frameOf, holds, type Lens, type Spot } from "./frame";

const floor = new Plane(new Vector3(0, 1, 0), 0);

/** Going along with a fight: metres above it at most, and for how long one step of the eye glides. */
const FOLLOW_MOST = 96;
/** And so high at most to see the whole own line before a battle, or men become dots. */
const GATHER_MOST = 130;
/** And so high for one own squad beside a spell that has fallen far from all of them. */
const WITNESS_MOST = 190;
/** From so high both armies are seen together, a flag of each under the finger. */
const OVER_MOST = 260;
/** The height of a flag over a squad, pixels. */
const FLAG = 60;
const FOLLOW_S = 2.5;
const OVER_S = 1.1;
/** An eye that hangs this many times higher than it takes comes down to the fight. */
const TOO_HIGH = 1.7;
/**
 * A long way to another fight goes in an arc: so many metres up for every metre that is left beyond the first ones.
 * From above one sees where the squads stand; low over the roofs one sees roofs.
 */
const ARC = { from: 14, rise: 1.6, most: 130 };

export interface TapInfo {
  /** Pixels from the corner of the screen. */
  x: number;
  y: number;
  /** The place on the ground, metres from the middle of the field. */
  ground: Vector3 | null;
  /** A second finger, a right click or a long press: the other meaning of a tap. */
  other: boolean;
}

/**
 * The camera of a commander: hangs over a point of the field. One finger drags the ground, two fingers
 * pinch and turn; a mouse drags, zooms to the pointer and turns with the right button.
 * The closer it is, the lower it looks, so faces are seen near by and streets from above.
 */
export class FieldCamera {
  readonly camera = new PerspectiveCamera(36, 1, 0.6, 900);
  private goal = { x: 0, z: 0, far: 90, turn: 0, lean: 0 };
  private now = { x: 0, z: 0, far: 90, turn: 0, lean: 0 };
  private fingers = new Map<number, { x: number; y: number }>();
  private start = { x: 0, y: 0, time: 0, moved: false, button: 0, many: false };
  private speed = { x: 0, z: 0 };
  private keys = new Set<string>();
  private ray = new Raycaster();
  private undo: Array<() => void> = [];
  private hold: ReturnType<typeof setTimeout> | null = null;
  onTap: ((tap: TapInfo) => void) | null = null;
  onDrag: ((phase: "start" | "move" | "end", tap: TapInfo) => boolean) | null = null;
  private dragging = false;
  /** When the player last moved the camera or tapped the field. */
  private touched = performance.now();
  /** When the player last dragged, pinched or turned: a tap is an order, not a look. */
  private moved = Number.NEGATIVE_INFINITY;
  /** How far away the player has chosen to look from; the eye that goes along keeps to it. */
  private liked: number | null = null;
  /** Pixels at the bottom, at the top and on the left under panels: the eye rests in the middle of what is left. */
  covered = 0;
  roof = 0;
  aside = 0;
  /** How high the board stands right now; `covered` also keeps the place for its row of orders. */
  board = 0;
  private shift = { x: 0, y: 0 };
  private size = { w: 1, h: 1 };
  /** Seconds left of a slow flight; the first touch ends it. */
  private flight = 0;
  /** Whether the way there goes in an arc. */
  private arc = false;

  constructor(
    private readonly element: HTMLElement,
    private readonly half: number,
    private readonly limits = { near: 13, far: 235 },
    /** Radians added to the look from above: between houses the streets are seen only from higher up. */
    private readonly steep = 0,
  ) {
    const on = <K extends keyof HTMLElementEventMap>(
      name: K,
      f: (e: HTMLElementEventMap[K]) => void,
      passive = true,
    ) => {
      element.addEventListener(name, f, { passive });
      this.undo.push(() => element.removeEventListener(name, f));
    };
    element.style.touchAction = "none";
    on("pointerdown", (e) => this.down(e));
    on("pointermove", (e) => this.move(e));
    on("pointerup", (e) => this.up(e));
    on("pointercancel", (e) => this.up(e, true));
    on("contextmenu", (e) => e.preventDefault(), false);
    on(
      "wheel",
      (e) => {
        e.preventDefault();
        this.touched = this.moved = performance.now();
        const step = Math.exp(MathUtils.clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.008 : 0.0016));
        this.zoom(step, e.clientX, e.clientY);
      },
      false,
    );
    const key = (down: boolean) => (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      this.touched = performance.now();
      if (/^(Key[WASDQE]|Arrow)/.test(e.code)) this.moved = this.touched;
      if (down) this.keys.add(e.code);
      else this.keys.delete(e.code);
    };
    const [press, release, clear] = [key(true), key(false), () => this.keys.clear()];
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    this.undo.push(() => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    });
  }

  resize(width: number, height: number): void {
    this.size = { w: width, h: height };
    this.camera.aspect = width / Math.max(1, height);
    // A tall phone screen sees as much of the field across as a wide one sees down.
    this.camera.fov = this.camera.aspect < 0.8 ? 46 : 34;
    this.frameUp();
  }

  private frameUp(): void {
    const { w, h } = this.size;
    this.camera.setViewOffset(w, h, this.shift.x, this.shift.y, w, h);
  }

  /** Flies to a place. Without `jump` the way there is smooth. */
  look(x: number, z: number, far?: number, turn?: number, jump = false): void {
    this.goal.x = x;
    this.goal.z = z;
    if (far !== undefined) this.goal.far = far;
    if (turn !== undefined) this.goal.turn = turn;
    this.speed.x = this.speed.z = 0;
    this.limit();
    if (jump) this.now = { ...this.goal };
  }

  /** A finger has pointed at a place: the eye is there at once, whatever it was gliding to. */
  go(x: number, z: number): void {
    this.flight = 0;
    this.look(x, z);
  }

  /** The player looks somewhere over the small map: the same as dragging the ground. */
  visit(x: number, z: number): void {
    this.touched = this.moved = performance.now();
    this.go(x, z);
  }

  /** From wherever the eye is to a place, slowly and in an arc. */
  glide(x: number, z: number, far: number): void {
    this.look(x, z, far);
    this.flight = Math.max(this.flight, FOLLOW_S);
    this.arc = true;
  }

  /** Shows a squad together with the enemy in front of it, from as high as `most`; without one, just the squad. */
  frame(own: Spot, foe: Spot | null, most?: number): void {
    const eye = frameOf(own, foe, this.lens(this.covered + this.roof), most);
    // A finger has asked for them: no gliding over the roofs.
    this.flight = 0;
    this.look(eye.x, eye.z, Math.max(eye.far, this.liked ?? 0));
  }

  /** The player has looked round and given an order: the eye is free to go back to the fight. */
  release(): void {
    this.moved = Number.NEGATIVE_INFINITY;
  }

  /** Shows the whole line before a battle: all of these squads in the middle of what the panels leave. */
  gather(spots: readonly Spot[]): void {
    const eye = frameAll(spots, this.lens(this.covered + this.roof), Number.POSITIVE_INFINITY);
    this.look(eye.x, eye.z, Math.min(GATHER_MOST, eye.far));
  }

  /**
   * Those who will be sent and those they will be sent at, both on the screen. When they stand too far apart even for
   * the highest look, the own ones stay in the picture, and before them as much of the field as there is room for.
   * @returns whether all of them are in the picture
   */
  overlook(own: readonly Spot[], foes: readonly Spot[]): boolean {
    const lens = { ...this.lens(this.covered + this.roof), flag: FLAG / this.size.h };
    const all = frameAll([...own, ...foes], lens, Number.POSITIVE_INFINITY);
    const fits = all.far <= OVER_MOST;
    const eye = fits ? all : before(own, foes, lens, GATHER_MOST);
    const far = Math.max(eye.far, this.liked ?? 0);
    const there = Math.hypot(eye.x - this.goal.x, eye.z - this.goal.z) < 4 && Math.abs(far / this.goal.far - 1) < 0.08;
    if (!there) {
      this.look(eye.x, eye.z, far);
      this.flight = Math.max(this.flight, OVER_S);
      this.arc = false;
    }
    return fits;
  }

  /**
   * Something falls on a place: the eye has it in the picture together with as many of these squads, the first ones
   * first, as can be seen without going too high. When all of it is in sight already, the eye stays where it is.
   */
  witness(place: readonly Spot[], squads: readonly Spot[]): void {
    const lens = this.lens(this.covered + this.roof);
    let seen = company(place, squads, lens, Math.max(GATHER_MOST, this.goal.far));
    if (seen.length === place.length) seen = company(place, squads.slice(0, 1), lens, WITNESS_MOST);
    if (holds(this.goal, this.goal.far, seen, lens)) return;
    const eye = frameAll(seen, lens, Number.POSITIVE_INFINITY);
    this.flight = 0;
    this.look(eye.x, eye.z, Math.max(eye.far, this.liked ?? 0));
  }

  /**
   * Goes along with a fight: slowly, only when the fight is about to leave the picture, and only as much higher or
   * lower as it takes to see all of these squads. The height the player has chosen stays. When the eye does move, it
   * takes as many of the `others` into the picture as there is room for: a captain wants to see the army.
   */
  follow(spots: readonly Spot[], others: readonly Spot[] = []): void {
    const lens = this.lens(this.covered + this.roof);
    const crowd = company(spots, others, lens, this.liked ?? GATHER_MOST);
    const eye = frameAll(crowd, lens, crowd.length > spots.length ? GATHER_MOST : FOLLOW_MOST);
    const high = this.liked === null && this.goal.far > eye.far * TOO_HIGH;
    if (!high && holds(this.goal, this.goal.far, spots, lens)) return;
    const far = this.liked ?? (Math.abs(eye.far / this.goal.far - 1) > 0.15 ? eye.far : this.goal.far);
    this.glide(eye.x, eye.z, far);
  }

  /** `under` is how many pixels of the height the panels take. */
  private lens(under: number): Lens {
    const { w, h } = this.size;
    return {
      turn: this.goal.turn,
      tall: MathUtils.degToRad(this.camera.fov),
      aspect: w / Math.max(1, h),
      free: Math.max(0.3, 1 - under / Math.max(1, h)),
    };
  }

  /** From one place to another as in a film: the eye glides, the player may take over at any moment. */
  fly(from: { x: number; z: number; far: number; turn: number }, seconds: number): void {
    this.now = { ...this.now, ...from };
    this.flight = seconds;
    this.arc = false;
    this.place();
  }

  /** Seconds since the player last used the camera. */
  get idle(): number {
    return (performance.now() - this.touched) / 1000;
  }
  /** Seconds since the player last moved the camera by hand. */
  get left(): number {
    return (performance.now() - this.moved) / 1000;
  }
  get turn(): number {
    return this.now.turn;
  }
  get distance(): number {
    return this.now.far;
  }
  get middle(): { x: number; z: number } {
    return { x: this.now.x, z: this.now.z };
  }

  /** The point of the ground under a pixel. */
  pick(x: number, y: number): Vector3 | null {
    const box = this.element.getBoundingClientRect();
    const at = new Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2);
    this.ray.setFromCamera(at, this.camera);
    return this.ray.ray.intersectPlane(floor, new Vector3());
  }

  /** The four corners of what is seen, on the ground. Null while the horizon is in sight. */
  corners(): Vector3[] | null {
    const box = this.element.getBoundingClientRect();
    const [l, t, r, b] = [box.left, box.top, box.right, box.bottom];
    const found = [this.pick(l, t), this.pick(r, t), this.pick(r, b), this.pick(l, b)];
    return found.every((p) => p !== null) ? (found as Vector3[]) : null;
  }

  private tap(e: PointerEvent, other = false): TapInfo {
    return { x: e.clientX, y: e.clientY, ground: this.pick(e.clientX, e.clientY), other };
  }

  private down(e: PointerEvent): void {
    this.touched = performance.now();
    this.flight = 0;
    this.element.setPointerCapture?.(e.pointerId);
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.speed.x = this.speed.z = 0;
    if (this.fingers.size > 1) {
      this.start.many = true;
      this.start.moved = true;
      if (this.hold) clearTimeout(this.hold);
      if (this.dragging) this.onDrag?.("end", this.tap(e));
      this.dragging = false;
      return;
    }
    this.start = { x: e.clientX, y: e.clientY, time: performance.now(), moved: false, button: e.button, many: false };
    this.dragging = e.button === 0 && this.onDrag?.("start", this.tap(e)) === true;
    if (e.pointerType === "touch" && !this.dragging) {
      this.hold = setTimeout(() => {
        if (this.start.moved || this.fingers.size !== 1) return;
        this.start.moved = true;
        this.onTap?.(this.tap(e, true));
      }, 480);
    }
  }

  private move(e: PointerEvent): void {
    const old = this.fingers.get(e.pointerId);
    if (!old) return;
    const [dx, dy] = [e.clientX - old.x, e.clientY - old.y];
    if (Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) > (e.pointerType === "touch" ? 11 : 5)) {
      if (!this.start.moved && this.hold) clearTimeout(this.hold);
      this.start.moved = true;
    }
    if (this.dragging) {
      old.x = e.clientX;
      old.y = e.clientY;
      this.onDrag?.("move", this.tap(e));
      return;
    }
    if (!this.start.moved) return;
    this.moved = performance.now();
    if (this.fingers.size === 1) {
      if (this.start.button === 2) {
        this.goal.turn -= dx * 0.006;
        this.goal.lean = MathUtils.clamp(this.goal.lean + dy * 0.004, -0.5, 0.5);
      } else this.pan(old.x, old.y, e.clientX, e.clientY);
    } else if (this.fingers.size === 2) {
      const other = [...this.fingers.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const [ax, ay, bx, by] = [old.x - other.x, old.y - other.y, e.clientX - other.x, e.clientY - other.y];
        const [cx, cy] = [(e.clientX + other.x) / 2, (e.clientY + other.y) / 2];
        this.zoom(Math.hypot(ax, ay) / Math.max(12, Math.hypot(bx, by)), cx, cy);
        let turn = Math.atan2(by, bx) - Math.atan2(ay, ax);
        if (turn > Math.PI) turn -= Math.PI * 2;
        if (turn < -Math.PI) turn += Math.PI * 2;
        this.goal.turn += turn;
        this.pan(cx - dx / 2, cy - dy / 2, cx, cy);
      }
    }
    old.x = e.clientX;
    old.y = e.clientY;
  }

  private up(e: PointerEvent, cancelled = false): void {
    this.touched = performance.now();
    if (!this.fingers.delete(e.pointerId)) return;
    if (this.hold) clearTimeout(this.hold);
    if (this.dragging) {
      this.dragging = false;
      this.onDrag?.("end", this.tap(e));
      if (this.start.moved) return;
    }
    if (this.fingers.size > 0) return;
    if (!this.start.moved && !cancelled) this.onTap?.(this.tap(e, this.start.button === 2));
  }

  /** The ground stays under the finger. */
  private pan(x0: number, y0: number, x1: number, y1: number): void {
    const [a, b] = [this.pick(x0, y0), this.pick(x1, y1)];
    if (!a || !b) return;
    const [dx, dz] = [a.x - b.x, a.z - b.z];
    const most = this.now.far * 0.4;
    const k = Math.min(1, most / (Math.hypot(dx, dz) || 1));
    for (const p of [this.goal, this.now]) {
      p.x += dx * k;
      p.z += dz * k;
    }
    this.speed.x = this.speed.x * 0.6 + dx * k * 0.4 * 60;
    this.speed.z = this.speed.z * 0.6 + dz * k * 0.4 * 60;
    this.limit();
    this.place();
  }

  zoom(step: number, x?: number, y?: number): void {
    const before = this.goal.far;
    this.goal.far = this.liked = MathUtils.clamp(before * step, this.limits.near, this.limits.far);
    if (x === undefined || y === undefined) return;
    const at = this.pick(x, y);
    if (!at) return;
    const k = 1 - this.goal.far / before;
    this.goal.x += (at.x - this.goal.x) * k;
    this.goal.z += (at.z - this.goal.z) * k;
    this.limit();
  }

  private limit(): void {
    const edge = this.half * 0.97;
    this.goal.x = MathUtils.clamp(this.goal.x, -edge, edge);
    this.goal.z = MathUtils.clamp(this.goal.z, -edge, edge);
  }

  private place(): void {
    const { x, z, far, turn, lean } = this.now;
    const t = MathUtils.clamp(Math.log(far / this.limits.near) / Math.log(170 / this.limits.near), 0, 1);
    const pitch = MathUtils.clamp(0.3 + t ** 1.6 * 0.72 + this.steep * (0.45 + 0.55 * t) + lean, 0.16, 1.45);
    this.camera.position.set(
      x + Math.sin(turn) * Math.cos(pitch) * far,
      Math.sin(pitch) * far + 0.6,
      z + Math.cos(turn) * Math.cos(pitch) * far,
    );
    this.camera.lookAt(x, 0.6, z);
    this.camera.updateMatrixWorld();
  }

  update(dt: number): void {
    const go = this.now.far * 0.9 * dt;
    const [sin, cos] = [Math.sin(this.now.turn), Math.cos(this.now.turn)];
    const step = (right: number, down: number) => {
      this.goal.x += (cos * right + sin * down) * go;
      this.goal.z += (cos * down - sin * right) * go;
    };
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) step(0, -1);
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) step(0, 1);
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) step(-1, 0);
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) step(1, 0);
    if (this.keys.has("KeyQ")) this.goal.turn += dt * 1.6;
    if (this.keys.has("KeyE")) this.goal.turn -= dt * 1.6;
    if (this.fingers.size === 0) {
      this.goal.x += this.speed.x * dt;
      this.goal.z += this.speed.z * dt;
      const slow = Math.exp(-dt * 5);
      this.speed.x *= slow;
      this.speed.z *= slow;
    }
    this.limit();
    if (this.fingers.size > 0 || this.keys.size > 0) this.flight = 0;
    this.flight = Math.max(0, this.flight - dt);
    const ease = 1 - Math.exp(-dt * (this.flight > 0 ? 1.5 : 9));
    const left = Math.hypot(this.goal.x - this.now.x, this.goal.z - this.now.z) - ARC.from;
    const rise = this.flight > 0 && this.arc ? MathUtils.clamp(left * ARC.rise, 0, ARC.most) : 0;
    for (const k of ["x", "z", "far", "turn", "lean"] as const)
      this.now[k] += (this.goal[k] + (k === "far" ? rise : 0) - this.now[k]) * ease;
    this.place();
    const { w, h } = this.size;
    const y = (Math.min(this.covered, h * 0.6) - Math.min(this.roof, h * 0.4)) / 2 - this.shift.y;
    const x = -Math.min(this.aside, w * 0.5) / 2 - this.shift.x;
    if (Math.abs(x) + Math.abs(y) > 0.5) {
      const k = 1 - Math.exp(-dt * 6);
      this.shift.x += x * k;
      this.shift.y += y * k;
      this.frameUp();
    }
  }

  dispose(): void {
    if (this.hold) clearTimeout(this.hold);
    for (const f of this.undo) f();
  }
}
