import { DataTexture, FloatType, type IUniform, NearestFilter, RGBAFormat } from "three";
import { within } from "./footing";

type Flat = readonly [number, number];

/** A house that can step out of the way apart from its neighbours. */
export interface Unit {
  /** What it stands on, metres, against the clock as seen from above. */
  rings: ReadonlyArray<readonly Flat[]>;
  /** How much of the walls is left when it is open, metres. */
  left: number;
  /**
   * Where its walls end and the roof begins. Such a house is not opened, it sinks: only `LOW` of the walls stays over
   * the ground, under a flatter roof. Without it the house is cut across, and its rooms are seen.
   */
  eave?: number | undefined;
  /** Where its roof ends; lower ones hide less. */
  high: number;
}

/** In the shader's list of heights: nothing is cut. */
export const WHOLE = 1000;
/** A house that has sunk: walls so high, metres, and a roof no higher than that over them. */
export const LOW = 1.7;
const FLAT = 3.2;
/** Somebody who must be seen: a place on the ground and how high the chest is over it, metres. */
export type Man = readonly [x: number, z: number, chest: number];
/** A house stays open for a moment after it is no longer in the way, or it would blink. */
const LINGER = 0.7;
/** A tower or a shed no wider than this, metres to its corner, hides a few men and not a squad: it opens for half of one. */
const NARROW = 3.6;

const crosses = (p: Flat, q: Flat, a: Flat, b: Flat): boolean => {
  const side = (u: Flat, v: Flat, w: Flat) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  return side(p, q, a) > 0 !== side(p, q, b) > 0 && side(a, b, p) > 0 !== side(a, b, q) > 0;
};

/** Whether the house stands between the eye and somebody at `man`. */
export function hides(unit: Unit, eye: Eye, [x, z, chest]: Man): boolean {
  // The look goes up from the man to the eye: beyond `long` of the way it is already over the roof.
  const long = (unit.high - chest) / Math.max(eye.y - chest, 0.1);
  if (long <= 0) return false;
  const man: Flat = [x, z];
  const end: Flat = [x + (eye.x - x) * Math.min(1, long), z + (eye.z - z) * Math.min(1, long)];
  return unit.rings.some(
    (ring) => within(ring, x, z) || ring.some((a, i) => crosses(man, end, a, ring[(i + 1) % ring.length] as Flat)),
  );
}

interface Eye {
  x: number;
  y: number;
  z: number;
}

/**
 * Houses in the way of the eye make room. A small one with rooms loses its roof: the walls are left to a man's height,
 * as on a plan. A big one sinks and stays a house. Every face knows the number of its house, and a small picture says
 * of each: where it is cut, how far it has sunk (0..1), where its eave is, how much flatter its roof gets.
 */
export class Cutaway {
  readonly cuts: IUniform<DataTexture>;
  private readonly levels: Float32Array<ArrayBuffer>;
  /** Seconds a house still has to stay open. */
  private readonly rest: Float32Array;
  private readonly inWay: boolean[];
  private readonly rounds: ReadonlyArray<{ x: number; z: number; r: number }>;

  constructor(readonly units: readonly Unit[]) {
    this.levels = new Float32Array(Math.max(1, units.length) * 4);
    this.levels.set([WHOLE, 0, 0, 1]);
    units.forEach(({ eave = 0, high }, i) => {
      // `high` is four fifths of the whole house.
      this.levels.set([WHOLE, 0, eave, Math.min(0.6, FLAT / Math.max(1, high * 1.25 - eave))], i * 4);
    });
    this.rest = new Float32Array(units.length);
    this.inWay = units.map(() => false);
    const texture = new DataTexture(this.levels, this.levels.length / 4, 1, RGBAFormat, FloatType);
    texture.minFilter = texture.magFilter = NearestFilter;
    texture.needsUpdate = true;
    this.cuts = { value: texture };
    this.rounds = units.map(({ rings }) => {
      const all = rings.flat();
      const [x, z] = [0, 1].map((k) => all.reduce((sum, p) => sum + (p[k] as number), 0) / all.length) as [
        number,
        number,
      ];
      return { x, z, r: Math.max(...all.map((p) => Math.hypot(p[0] - x, p[1] - z))) };
    });
  }

  /** How many houses make room now. */
  get open(): number {
    return this.units.filter((_, i) => (this.levels[i * 4] as number) < WHOLE || (this.levels[i * 4 + 1] as number) > 0)
      .length;
  }

  /** Finds the houses in the way. Every squad is a few of its men; one man behind a corner opens nothing. */
  look(eye: Eye, squads: ReadonlyArray<readonly Man[]>): void {
    this.units.forEach((unit, i) => {
      const round = this.rounds[i] as { x: number; z: number; r: number };
      this.inWay[i] = squads.some((men) => {
        const many = round.r < NARROW ? Math.ceil(men.length / 2) : Math.min(2, men.length);
        let unseen = 0;
        for (const man of men) {
          const reach = (unit.high / Math.max(eye.y, 0.1)) * Math.hypot(eye.x - man[0], eye.z - man[1]);
          if (Math.hypot(man[0] - round.x, man[1] - round.z) < round.r + reach && hides(unit, eye, man)) unseen++;
          if (unseen >= many) return true;
        }
        return false;
      });
    });
  }

  /** `dt` in seconds; an endless one opens and closes at once. */
  update(dt: number): void {
    let moved = false;
    this.units.forEach((unit, i) => {
      const rest = this.inWay[i] ? LINGER : Math.max(0, (this.rest[i] as number) - dt);
      this.rest[i] = rest;
      const share = 1 - Math.exp(-dt * (rest > 0 ? 9 : 6));
      if (unit.eave !== undefined) {
        const [now, goal] = [this.levels[i * 4 + 1] as number, rest > 0 ? 1 : 0];
        if (now === goal) return;
        const next = now + (goal - now) * share;
        this.levels[i * 4 + 1] = Math.abs(next - goal) < 0.01 ? goal : next;
        moved = true;
        return;
      }
      const now = this.levels[i * 4] as number;
      if (rest === 0 && now === WHOLE) return;
      const top = unit.high + 5;
      const goal = rest > 0 ? unit.left : top;
      const next = Math.min(now, top) + (goal - Math.min(now, top)) * share;
      const level = Math.abs(next - goal) < 0.05 ? (rest > 0 ? unit.left : WHOLE) : next;
      if (level === now) return;
      this.levels[i * 4] = level;
      moved = true;
    });
    if (moved) this.cuts.value.needsUpdate = true;
  }

  dispose(): void {
    this.cuts.value.dispose();
  }
}
