type Flat = readonly [number, number];

/** Squares of half a metre. */
const fine = 0.5;
/** Nobody scrapes along a wall. */
const elbow = 0.45;

const apart = (x: number, z: number, [ax, az]: Flat, [bx, bz]: Flat): number => {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

/** Whether a place lies inside a ring of corners. */
export function within(ring: readonly Flat[], x: number, z: number): boolean {
  let odd = false;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length] as Flat;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  });
  return odd;
}

/**
 * Where a man can put his feet, to half a metre. The engine moves a squad as one point over squares of two metres;
 * the men around that point must not stand in walls. Metres from the middle of the field.
 */
export class Footing {
  private readonly n: number;
  private readonly half: number;
  private readonly taken: Uint8Array;

  constructor(metres: number, houses: ReadonlyArray<readonly Flat[]>, wet: (x: number, z: number) => boolean) {
    this.half = metres / 2;
    this.n = Math.ceil(metres / fine);
    this.taken = new Uint8Array(this.n * this.n);
    const middle = (i: number) => (i + 0.5) * fine - this.half;
    for (let j = 0; j < this.n; j++)
      for (let i = 0; i < this.n; i++) if (wet(middle(i), middle(j))) this.taken[j * this.n + i] = 1;
    for (const ring of houses) {
      const cell = (v: number) => Math.max(0, Math.min(this.n - 1, Math.floor((v + this.half) / fine)));
      const [xs, zs] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
      for (let j = cell(Math.min(...zs) - elbow); j <= cell(Math.max(...zs) + elbow); j++) {
        for (let i = cell(Math.min(...xs) - elbow); i <= cell(Math.max(...xs) + elbow); i++) {
          const [x, z] = [middle(i), middle(j)];
          if (within(ring, x, z) || ring.some((p, k) => apart(x, z, p, ring[(k + 1) % ring.length] as Flat) < elbow))
            this.taken[j * this.n + i] = 1;
        }
      }
    }
  }

  free(x: number, z: number): boolean {
    const [i, j] = [Math.floor((x + this.half) / fine), Math.floor((z + this.half) / fine)];
    // Beyond the edge of the field there is nothing in the way.
    return i < 0 || j < 0 || i >= this.n || j >= this.n || this.taken[j * this.n + i] === 0;
  }

  /** How far one can go from a place along `dx, dz` (of length one), at most `most` metres. */
  reach(x: number, z: number, dx: number, dz: number, most: number): number {
    for (let far = fine; far < most + fine; far += fine) {
      const at = Math.min(far, most);
      if (!this.free(x + dx * at, z + dz * at)) return Math.max(0, at - fine);
    }
    return most;
  }

  /** The closest place where one can stand. */
  near(x: number, z: number): Flat {
    if (this.free(x, z)) return [x, z];
    for (let r = fine; r <= 12; r += fine) {
      for (let k = 0; k < 16; k++) {
        const [px, pz] = [x + Math.cos((k * Math.PI) / 8) * r, z + Math.sin((k * Math.PI) / 8) * r];
        if (this.free(px, pz)) return [px, pz];
      }
    }
    return [x, z];
  }
}

/** The shape of a squad: rows one behind another, the first one ahead. Metres. */
export interface Ranks {
  x: number;
  z: number;
  /** Radians on the map: 0 = north, clockwise. */
  angle: number;
  count: number;
  columns: number;
  spacing: number;
  /** Riders and flocks go as a wedge: every metre to the side is so much of a metre to the back. */
  slant: number;
}

/** Ranks between walls: which share of its full size each part keeps. */
export interface Squeeze {
  x: number;
  z: number;
  /** Metres free before the squad: there its hero goes. */
  ahead: number;
  front: number;
  back: number;
  /** Two for every row: its left half and its right half. */
  sides: number[];
}

const share = (free: number, whole: number) => (whole <= 0 ? 1 : Math.min(1, free / whole));

/** Every row goes as wide as the street lets it, so that nobody is inside a house or behind it. */
export function squeeze(footing: Footing, r: Ranks): Squeeze {
  const [x, z] = footing.near(r.x, r.z);
  const [sin, cos] = [Math.sin(r.angle), Math.cos(r.angle)];
  const rows = Math.ceil(r.count / r.columns);
  const deep = ((rows - 1) / 2) * r.spacing;
  const ahead = footing.reach(x, z, sin, -cos, deep + r.spacing / 2 + 1.2);
  const front = share(ahead, deep);
  const back = share(footing.reach(x, z, -sin, cos, deep), deep);
  const sides: number[] = [];
  const long = Math.hypot(1, r.slant);
  for (let row = 0; row < rows; row++) {
    const full = ((rows - 1) / 2 - row) * r.spacing;
    const along = full * (full > 0 ? front : back);
    const wide = (Math.min(r.columns, r.count - row * r.columns) / 2) * r.spacing * long;
    for (const side of [-1, 1]) {
      const [dx, dz] = [(side * cos - r.slant * sin) / long, (side * sin + r.slant * cos) / long];
      sides.push(share(footing.reach(x + sin * along, z - cos * along, dx, dz, wide), wide));
    }
  }
  return { x, z, ahead, front, back, sides };
}
